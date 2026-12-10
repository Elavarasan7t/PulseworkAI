export const normalizeStatus = (status) => {
    if (!status) return "To do";
    const value = status.trim().toLowerCase();
    if (value === "doing" || value === "in progress") return "Doing";
    if (value === "done" || value === "completed" || value === "complete") {
        return "Done";
    }
    return "To do";
};

export const isImageAttachment = (url, name) => {
    const target = `${name || ""} ${url || ""}`.toLowerCase();
    return (
        /\.(png|jpe?g|gif|webp|bmp|svg)(\?|$|\s)/.test(target) ||
        (url || "").includes("/image/upload/")
    );
};
