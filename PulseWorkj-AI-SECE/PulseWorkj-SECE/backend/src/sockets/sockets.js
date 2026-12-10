import http from "http";
import { Server } from "socket.io";

const server = http.createServer();

const io = new Server(server);

io.on("connection", (socket) => {

    console.log("A user connected", socket.id);
    socket.on("send_message", (data) => {
        console.log("Message from:", socket.id)
        console.log("recived message", data)
        io.emit("recieve_message", {
            response: "Message recieved successfully", data
        })
    })
    socket.on("disconnect", () => {
        console.log("A user disconnected:", socket.id);
    });

});

server.listen(3000, () => {
    console.log("Server running on port 3000");
});