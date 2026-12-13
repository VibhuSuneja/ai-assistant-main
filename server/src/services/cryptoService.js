const crypto = require("crypto");
const bcrypt = require("bcryptjs");

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const SCRYPT_SALT_BYTES = 16;
const SCRYPT_MAXMEM = 64 * 1024 * 1024;

const ENC_SALT = Buffer.from("ai-assistant-enc-salt", "utf8");
const ENC_INFO = Buffer.from("field-encryption-v1", "utf8");
const TELEMETRY_SALT = Buffer.from("ai-assistant-telemetry-salt", "utf8");
const TELEMETRY_INFO = Buffer.from("telemetry-hmac-v1", "utf8");

// Precomputed dummy scrypt hash for timing equalization on non-existent users
const DUMMY_SALT = crypto.randomBytes(SCRYPT_SALT_BYTES);
const DUMMY_DERIVED = crypto.scryptSync(
  "dummy-timing-equalization-password",
  DUMMY_SALT,
  SCRYPT_KEYLEN,
  { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: SCRYPT_MAXMEM }
);
const DUMMY_SCRYPT_HASH = `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${DUMMY_SALT.toString(
  "hex"
)}$${DUMMY_DERIVED.toString("hex")}`;

function scryptAsync(password, salt, keylen, options) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keylen, options, (err, derivedKey) => {
      if (err) return reject(err);
      resolve(derivedKey);
    });
  });
}

function isLegacyBcryptHash(storedHash) {
  return (
    typeof storedHash === "string" &&
    (storedHash.startsWith("$2a$") ||
      storedHash.startsWith("$2b$") ||
      storedHash.startsWith("$2y$"))
  );
}

async function hashPassword(plain) {
  if (typeof plain !== "string" || plain.length === 0) {
    throw new TypeError("Password must be a non-empty string");
  }
  const salt = crypto.randomBytes(SCRYPT_SALT_BYTES);
  const derivedKey = await scryptAsync(plain, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: SCRYPT_MAXMEM,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString(
    "hex"
  )}$${derivedKey.toString("hex")}`;
}

async function verifyPassword(plain, storedHash) {
  if (typeof plain !== "string" || typeof storedHash !== "string" || !storedHash) {
    return false;
  }

  if (isLegacyBcryptHash(storedHash)) {
    return bcrypt.compare(plain, storedHash);
  }

  if (!storedHash.startsWith("scrypt$")) {
    return false;
  }

  const parts = storedHash.split("$");
  if (parts.length !== 6) {
    return false;
  }

  const [, nStr, rStr, pStr, saltHex, keyHex] = parts;
  const N = Number(nStr);
  const r = Number(rStr);
  const p = Number(pStr);

  if (
    !Number.isInteger(N) ||
    !Number.isInteger(r) ||
    !Number.isInteger(p) ||
    N < 1024 ||
    N > 1048576 ||
    r < 1 ||
    r > 64 ||
    p < 1 ||
    p > 16
  ) {
    return false;
  }

  if (
    !/^[0-9a-fA-F]+$/.test(saltHex) ||
    !/^[0-9a-fA-F]+$/.test(keyHex) ||
    saltHex.length % 2 !== 0 ||
    keyHex.length % 2 !== 0
  ) {
    return false;
  }

  const saltBuf = Buffer.from(saltHex, "hex");
  const expectedBuf = Buffer.from(keyHex, "hex");
  if (saltBuf.length === 0 || expectedBuf.length === 0) {
    return false;
  }

  const derivedBuf = await scryptAsync(plain, saltBuf, expectedBuf.length, {
    N,
    r,
    p,
    maxmem: SCRYPT_MAXMEM,
  });

  if (derivedBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(derivedBuf, expectedBuf);
}

async function verifyDummyTimingHash(plain) {
  const candidate = typeof plain === "string" ? plain : "";
  await verifyPassword(candidate, DUMMY_SCRYPT_HASH);
  return false;
}

function generateOpaqueToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString("hex");
}

function hashToken(rawToken) {
  return crypto.createHash("sha256").update(String(rawToken)).digest("hex");
}

function timingSafeEqualHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string") {
    return false;
  }
  if (
    a.length === 0 ||
    a.length !== b.length ||
    a.length % 2 !== 0 ||
    !/^[0-9a-fA-F]+$/.test(a) ||
    !/^[0-9a-fA-F]+$/.test(b)
  ) {
    return false;
  }
  const bufA = Buffer.from(a, "hex");
  const bufB = Buffer.from(b, "hex");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function getMasterKeyMaterial() {
  const rawEncKey =
    typeof process.env.DATA_ENCRYPTION_KEY === "string"
      ? process.env.DATA_ENCRYPTION_KEY.trim()
      : "";

  if (rawEncKey) {
    if (/^[0-9a-fA-F]{64}$/.test(rawEncKey)) {
      return { key: Buffer.from(rawEncKey, "hex"), source: "data_key" };
    }
    const b64 = Buffer.from(rawEncKey, "base64");
    if (
      b64.length === 32 &&
      b64.toString("base64").replace(/=+$/, "") === rawEncKey.replace(/=+$/, "")
    ) {
      return { key: b64, source: "data_key" };
    }
    return {
      key: crypto.createHash("sha256").update(rawEncKey, "utf8").digest(),
      source: "data_key",
    };
  }

  const jwtSecret =
    typeof process.env.JWT_SECRET === "string" ? process.env.JWT_SECRET.trim() : "";

  if (jwtSecret) {
    return { key: Buffer.from(jwtSecret, "utf8"), source: "jwt_hkdf" };
  }

  throw new Error(
    "Missing encryption key configuration: DATA_ENCRYPTION_KEY or JWT_SECRET must be set"
  );
}

function getFieldEncryptionKey() {
  const { key, source } = getMasterKeyMaterial();
  if (source === "data_key") {
    return key;
  }
  return Buffer.from(
    crypto.hkdfSync("sha256", key, ENC_SALT, ENC_INFO, 32)
  );
}

function getTelemetryHmacKey() {
  const { key } = getMasterKeyMaterial();
  return Buffer.from(
    crypto.hkdfSync("sha256", key, TELEMETRY_SALT, TELEMETRY_INFO, 32)
  );
}

function encryptSensitive(plaintext) {
  const key = getFieldEncryptionKey();
  const iv = crypto.randomBytes(12);
  const text =
    plaintext === null || plaintext === undefined ? "" : String(plaintext);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(text, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${authTag.toString(
    "base64"
  )}:${encrypted.toString("base64")}`;
}

function decryptSensitive(ciphertext) {
  if (typeof ciphertext !== "string" || !ciphertext) {
    throw new TypeError("Ciphertext must be a non-empty string");
  }
  const parts = ciphertext.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Unsupported ciphertext format");
  }
  const [, ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, "base64");
  const authTag = Buffer.from(tagB64, "base64");
  const encrypted = Buffer.from(dataB64, "base64");

  if (iv.length !== 12 || authTag.length !== 16) {
    throw new Error("Invalid ciphertext metadata");
  }

  const key = getFieldEncryptionKey();
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

function hashTelemetry(value) {
  const key = getTelemetryHmacKey();
  const normalized =
    value === null || value === undefined ? "" : String(value);
  return crypto.createHmac("sha256", key).update(normalized, "utf8").digest("hex");
}

function maskIpAddress(ip) {
  if (typeof ip !== "string") return "unknown";
  let normalized = ip.trim();
  if (!normalized || normalized === "unknown") return "unknown";

  if (normalized.startsWith("::ffff:")) {
    normalized = normalized.slice(7);
  }

  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(
    normalized
  );
  if (ipv4Match) {
    return `${ipv4Match[1]}.${ipv4Match[2]}.${ipv4Match[3]}.xxx`;
  }

  if (normalized === "::1") {
    return "::1";
  }

  if (normalized.includes(":")) {
    const segments = normalized.split(":").filter((s) => s.length > 0);
    if (segments.length <= 2) {
      return `${segments[0] || ""}:xxxx`;
    }
    return `${segments.slice(0, 3).join(":")}:xxxx`;
  }

  return "masked";
}

module.exports = {
  SCRYPT_N,
  SCRYPT_R,
  SCRYPT_P,
  SCRYPT_KEYLEN,
  isLegacyBcryptHash,
  hashPassword,
  verifyPassword,
  verifyDummyTimingHash,
  generateOpaqueToken,
  hashToken,
  timingSafeEqualHex,
  encryptSensitive,
  decryptSensitive,
  hashTelemetry,
  maskIpAddress,
};

