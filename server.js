const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static("public"));

const users = {};
const userRooms = {};
const rooms = new Set();
const userVoiceRooms = {};
const roomMessages = {};
const voiceChannels = ["General Voice", "Gaming Voice", "Lounge Voice"];

io.on("connection", (socket) => {

    console.log("User connected:", socket.id);

    socket.emit("voice-channels-list", getVoiceChannelsWithUsers());

    socket.on("join-room", (data) => {

        const username = (data && typeof data.username === "string") ? data.username.trim() : "";
        const room = (data && typeof data.room === "string") ? data.room.trim() : "";

        if (!username || !room) return;

        // If the same socket re-joins, leave the previous room.
        const prevRoom = userRooms[socket.id];
        if (prevRoom && prevRoom !== room) {
            socket.leave(prevRoom);
        }

        users[socket.id] = username;
        userRooms[socket.id] = room;

        if (prevRoom && prevRoom !== room) {
            io.to(prevRoom).emit(
                "users-list",
                getRoomUsers(prevRoom)
            );

            if (Object.keys(getRoomUsers(prevRoom)).length === 0) {
                rooms.delete(prevRoom);
            }
        }

        socket.join(room);
        rooms.add(room);

        io.emit(
            "rooms-list",
            Array.from(rooms)
        );

        io.to(room).emit(
            "user-joined",
            `${username} joined room: ${room}`
        );

        io.to(room).emit(
            "users-list",
            getRoomUsers(room)
        );

        socket.emit("chat-history", roomMessages[room] || []);

        socket.emit(
            "private-message",
            `Welcome to room: ${room}`
        );

        // Retrieve and send active room peers to the newcomer for WebRTC auto-calling
        const roomPeers = [];
        for (let id in userRooms) {
            if (userRooms[id] === room && id !== socket.id) {
                roomPeers.push({
                    id,
                    username: users[id] || "Guest"
                });
            }
        }
        socket.emit("room-peers", { room, peers: roomPeers });

    });

    socket.on("typing", (data) => {
        const room = userRooms[socket.id];
        if (!room) return;

        socket.to(room).emit("user-typing", {
            id: socket.id,
            username: users[socket.id] || "Guest",
            isTyping: !!(data && data.isTyping)
        });
    });

    socket.on("chat-message", (data) => {

        const room = userRooms[socket.id];
        if (!room) return;

        const message = data && typeof data.message === "string" ? data.message : "";
        const username = data && typeof data.username === "string" ? data.username : users[socket.id];
        if (!message.trim() || !username) return;

        const msgObj = {
            username,
            message: message.trim()
        };

        if (!roomMessages[room]) {
            roomMessages[room] = [];
        }
        roomMessages[room].push(msgObj);
        if (roomMessages[room].length > 50) {
            roomMessages[room].shift();
        }

        io.to(room).emit(
            "chat-message",
            msgObj
        );

    });

    socket.on("send-private-message", (data) => {

        if (!data || typeof data !== "object") return;

        const targetId = data.targetId;
        const message = data.message;
        if (!targetId || typeof message !== "string") return;

        const trimmed = message.trim();
        if (!trimmed) return;

        // Only allow whispering to connected sockets we know about.
        if (!users[targetId]) return;

        const senderUsername = users[socket.id] || "Guest";
        const targetUsername = users[targetId];

        io.to(targetId).emit(
            "private-message",
            `From ${senderUsername}: ${trimmed}`
        );

        socket.emit(
            "private-message",
            `To ${targetUsername}: ${trimmed}`
        );

    });

    socket.on("webrtc-signal", (data) => {

        if (!data || typeof data !== "object") return;

        const targetId = data.targetId;
        if (!targetId || !users[targetId]) return;

        io.to(targetId).emit(
            "webrtc-signal",
            {
                ...data,
                senderId: socket.id,
                senderUsername: users[socket.id] || "Guest"
            }
        );

    });

    socket.on("join-voice-channel", (data) => {

        const channel = (data && typeof data.channel === "string") ? data.channel.trim() : "";
        if (!channel || !voiceChannels.includes(channel)) return;

        // Leave previous voice channel if any
        const prevChannel = userVoiceRooms[socket.id];
        if (prevChannel && prevChannel !== channel) {
            socket.leave(prevChannel);
            socket.to(prevChannel).emit("voice-user-left", {
                id: socket.id,
                username: users[socket.id] || "Guest"
            });
        }

        userVoiceRooms[socket.id] = channel;
        socket.join(channel);

        // Gather existing peers in this voice channel to initiate calling mesh
        const peers = [];
        for (let id in userVoiceRooms) {
            if (userVoiceRooms[id] === channel && id !== socket.id) {
                peers.push({
                    id,
                    username: users[id] || "Guest"
                });
            }
        }

        socket.emit("voice-channel-joined", {
            channel,
            peers
        });

        socket.to(channel).emit("voice-user-joined", {
            id: socket.id,
            username: users[socket.id] || "Guest"
        });

        io.emit("voice-channels-list", getVoiceChannelsWithUsers());

    });

    socket.on("leave-voice-channel", () => {

        const channel = userVoiceRooms[socket.id];
        if (!channel) return;

        delete userVoiceRooms[socket.id];
        socket.leave(channel);

        socket.to(channel).emit("voice-user-left", {
            id: socket.id,
            username: users[socket.id] || "Guest"
        });

        io.emit("voice-channels-list", getVoiceChannelsWithUsers());

    });

    socket.on("disconnect", () => {

        const room = userRooms[socket.id];
        const voiceChannel = userVoiceRooms[socket.id];

        if (voiceChannel) {
            delete userVoiceRooms[socket.id];
            socket.to(voiceChannel).emit("voice-user-left", {
                id: socket.id,
                username: users[socket.id] || "Guest"
            });
        }

        delete users[socket.id];
        delete userRooms[socket.id];

        if (room) {

            io.to(room).emit(
                "users-list",
                getRoomUsers(room)
            );

            // Remove empty rooms so the UI list doesn't grow forever.
            if (Object.keys(getRoomUsers(room)).length === 0) {
                rooms.delete(room);
            }
        }

        io.emit(
            "rooms-list",
            Array.from(rooms)
        );

        if (voiceChannel) {
            io.emit("voice-channels-list", getVoiceChannelsWithUsers());
        }

        console.log("User disconnected");

    });

});

function getRoomUsers(room) {

    const roomUsers = {};

    for (let id in userRooms) {

        if (userRooms[id] === room) {

            roomUsers[id] = users[id];

        }

    }

    return roomUsers;

}

function getVoiceChannelsWithUsers() {
    const list = {};
    voiceChannels.forEach(ch => {
        list[ch] = [];
    });
    for (let id in userVoiceRooms) {
        const ch = userVoiceRooms[id];
        if (list[ch]) {
            list[ch].push({
                id,
                username: users[id] || "Guest"
            });
        }
    }
    return list;
}

server.listen(3000, () => {

    console.log("Server running on port 3000");

});