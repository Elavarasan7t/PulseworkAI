import "./Card.css";

const users = [
    {
        id: 1,
        name: "Hariharan",
        role: "Frontend Developer",
        email: "Hari@gmail.com",
        status: "Active",
    },
    {
        id: 2,
        name: "Karthik",
        role: "Backend Developer",
        email: "karthik@gmail.com",
        status: "Active",
    },
    {
        id: 3,
        name: "Sanjaysrinivas",
        role: "UI Designer",
        email: "sanjaysrini@gmail.com",
        status: "Offline",
    },
];

const Users = () => {
    return (
        <section className="tasks-container">
            <h1>Users</h1>

            <div className="tasks-grid">
                {users.map((user) => (
                    <article key={user.id} className="task-card">
                        <div className="task-card-header">
                            <h2>{user.name}</h2>
                            <span className="task-status">{user.status}</span>
                        </div>
                        <p>Role: {user.role}</p>
                        <p className="task-meta">Email: {user.email}</p>
                    </article>
                ))}
            </div>
        </section>
    );
};

export default Users;
