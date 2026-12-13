require("dotenv").config();
const connectDB = require("./config/db.js");
const { createApp } = require("./app.js");

const jwtSecret =
  typeof process.env.JWT_SECRET === "string"
    ? process.env.JWT_SECRET.trim()
    : "";

if (!jwtSecret) {
  console.error(
    "Fatal startup error: JWT_SECRET environment variable must be set."
  );
  process.exit(1);
}

connectDB();

const app = createApp();
const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
