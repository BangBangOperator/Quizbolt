import { ZodError } from "zod";

// Every error leaves the server as { message, code }, with the HTTP status on the response.
// The frontend turns that into its ApiError, so these codes are the ones the screens already know:
// validation, not_found, unauthorized, invalid_credentials, email_taken, session_expired, ...
export class AppError extends Error {
  constructor(message, { code = "unknown", status = 400 } = {}) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = status;
  }
}

export const notFoundHandler = (req, res) => {
  res.status(404).json({ message: "That endpoint doesn't exist.", code: "not_found" });
};

// Express 5 passes errors from async routes here automatically.
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  if (err instanceof AppError) return res.status(err.status).json({ message: err.message, code: err.code });

  if (err instanceof ZodError) {
    const first = err.issues[0];
    const where = first?.path?.length ? `${first.path.join(".")}: ` : "";
    return res.status(400).json({ message: `${where}${first?.message ?? "Invalid request."}`, code: "validation" });
  }

  // body-parser problems: broken JSON, or a body that is too big
  if (err?.type === "entity.parse.failed") return res.status(400).json({ message: "The request body isn't valid JSON.", code: "validation" });
  if (err?.type === "entity.too.large") return res.status(413).json({ message: "The request is too large.", code: "validation" });

  console.error(err); // details stay in the server log, never in the response
  res.status(500).json({ message: "Something went wrong on our side. Please try again.", code: "server_error" });
}
