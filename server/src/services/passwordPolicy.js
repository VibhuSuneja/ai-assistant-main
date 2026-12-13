const { verifyPassword } = require("./cryptoService");

const MIN_PASSWORD_LENGTH = Number(process.env.MIN_PASSWORD_LENGTH || 10);
const MAX_PASSWORD_LENGTH = Number(process.env.MAX_PASSWORD_LENGTH || 128);
const PASSWORD_HISTORY_LIMIT = Number(process.env.PASSWORD_HISTORY_LIMIT || 5);

const WEAK_PASSWORD_DENYLIST = new Set([
  "password123!",
  "password@123",
  "password1234",
  "p@ssword123",
  "p@ssw0rd123",
  "passw0rd123!",
  "admin@1234",
  "admin1234!",
  "administrator1!",
  "qwerty123!",
  "qwerty@123",
  "welcome@123",
  "welcome123!",
  "letmein123!",
  "changeme123!",
  "abc123456!",
  "1234567890a!",
  "iloveyou123!",
  "sunshine123!",
  "princess123!",
  "football123!",
  "testuser123!",
]);

function validatePasswordStrength(password, { name, email } = {}) {
  const errors = [];

  if (typeof password !== "string") {
    return {
      valid: false,
      errors: ["Password must be a string."],
    };
  }

  if (password.length < MIN_PASSWORD_LENGTH) {
    errors.push(
      `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`
    );
  }

  if (password.length > MAX_PASSWORD_LENGTH) {
    errors.push(
      `Password must be no more than ${MAX_PASSWORD_LENGTH} characters long.`
    );
  }

  if (/\s/.test(password)) {
    errors.push("Password must not contain spaces or whitespace.");
  }

  if (!/[A-Z]/.test(password)) {
    errors.push("Password must contain at least one uppercase letter.");
  }

  if (!/[a-z]/.test(password)) {
    errors.push("Password must contain at least one lowercase letter.");
  }

  if (!/[0-9]/.test(password)) {
    errors.push("Password must contain at least one number.");
  }

  if (!/[^A-Za-z0-9\s]/.test(password)) {
    errors.push("Password must contain at least one special character.");
  }

  const lowerPassword = password.toLowerCase();

  if (typeof email === "string" && email.includes("@")) {
    const localPart = email.split("@")[0].trim().toLowerCase();
    if (localPart.length >= 3 && lowerPassword.includes(localPart)) {
      errors.push("Password must not contain your email username.");
    }
  }

  if (typeof name === "string" && name.trim().length > 0) {
    const tokens = name
      .toLowerCase()
      .split(/[\s._-]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 3);

    for (const token of tokens) {
      if (lowerPassword.includes(token)) {
        errors.push("Password must not contain your name.");
        break;
      }
    }
  }

  if (WEAK_PASSWORD_DENYLIST.has(lowerPassword)) {
    errors.push(
      "Password is too common. Please choose a more unique password."
    );
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

async function isPasswordReused(newPassword, user) {
  if (typeof newPassword !== "string" || !user) {
    return false;
  }

  if (
    typeof user.password === "string" &&
    (await verifyPassword(newPassword, user.password))
  ) {
    return true;
  }

  const history = Array.isArray(user.passwordHistory)
    ? user.passwordHistory.slice(-PASSWORD_HISTORY_LIMIT)
    : [];

  for (const entry of history) {
    if (
      entry &&
      typeof entry.hash === "string" &&
      (await verifyPassword(newPassword, entry.hash))
    ) {
      return true;
    }
  }

  return false;
}

async function assertPasswordHistoryAllowed(newPassword, user) {
  const reused = await isPasswordReused(newPassword, user);
  if (reused) {
    const err = new Error(
      `New password must not match your current password or your last ${PASSWORD_HISTORY_LIMIT} passwords.`
    );
    err.code = "PASSWORD_REUSED";
    err.statusCode = 400;
    throw err;
  }
  return true;
}

module.exports = {
  MIN_PASSWORD_LENGTH,
  MAX_PASSWORD_LENGTH,
  PASSWORD_HISTORY_LIMIT,
  WEAK_PASSWORD_DENYLIST,
  validatePasswordStrength,
  isPasswordReused,
  assertPasswordHistoryAllowed,
};

