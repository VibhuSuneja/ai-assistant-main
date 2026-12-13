export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 128;
export const PASSWORD_HISTORY_LIMIT = 5;

const WEAK_PASSWORD_DENYLIST = new Set([
  "password123!",
  "password@123",
  "password1234",
  "p@ssword123",
  "p@ssw0rd123",
  "p@ssword123!",
  "p@ssw0rd123!",
  "passw0rd123!",
  "admin@1234",
  "admin1234!",
  "administrator1!",
  "admin@12345",
  "qwerty123!",
  "qwerty@123",
  "qwerty1234!",
  "welcome@123",
  "welcome123!",
  "letmein123!",
  "letmein@123",
  "changeme123!",
  "changeme@123",
  "abc123456!",
  "1234567890a!",
  "123456789a!",
  "a123456789!",
  "iloveyou123!",
  "sunshine123!",
  "princess123!",
  "football123!",
  "testuser123!",
  "interview123!",
]);

export interface PasswordContext {
  name?: string;
  email?: string;
}

export interface PasswordRuleCheck {
  id:
    | "length"
    | "whitespace"
    | "uppercase"
    | "lowercase"
    | "digit"
    | "special"
    | "personalInfo"
    | "denylist";
  label: string;
  passed: boolean;
}

export interface PasswordStrengthEvaluation {
  valid: boolean;
  score: number; // 0..4
  strengthLabel: "Too Weak" | "Weak" | "Fair" | "Good" | "Strong";
  rules: PasswordRuleCheck[];
  errors: string[];
}

function extractPersonalTokens(context?: PasswordContext): string[] {
  const tokens: string[] = [];
  if (!context) return tokens;

  if (context.email && context.email.includes("@")) {
    const localPart = context.email.split("@")[0]?.trim().toLowerCase() ?? "";
    if (localPart.length >= 3) {
      tokens.push(localPart);
    }
  }

  if (context.name) {
    for (const part of context.name.trim().toLowerCase().split(/[\s._-]+/)) {
      if (part.length >= 3) {
        tokens.push(part);
      }
    }
  }

  return Array.from(new Set(tokens));
}

export function evaluatePasswordStrength(
  password: string,
  context?: PasswordContext
): PasswordStrengthEvaluation {
  const value = typeof password === "string" ? password : "";
  const lower = value.toLowerCase();
  const hasValue = value.length > 0;

  const lengthOk =
    value.length >= MIN_PASSWORD_LENGTH && value.length <= MAX_PASSWORD_LENGTH;
  const noWhitespace = hasValue && !/\s/.test(value);
  const hasUppercase = /[A-Z]/.test(value);
  const hasLowercase = /[a-z]/.test(value);
  const hasDigit = /[0-9]/.test(value);
  const hasSpecial = /[^A-Za-z0-9\s]/.test(value);

  const personalTokens = extractPersonalTokens(context);
  const containsPersonalToken =
    hasValue && personalTokens.some((token) => lower.includes(token));
  const noPersonalInfo = hasValue && !containsPersonalToken;

  const inDenylist = hasValue && WEAK_PASSWORD_DENYLIST.has(lower);
  const notInDenylist = hasValue && !inDenylist;

  const rules: PasswordRuleCheck[] = [
    {
      id: "length",
      label: `Between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters`,
      passed: lengthOk,
    },
    {
      id: "whitespace",
      label: "No spaces or whitespace characters",
      passed: noWhitespace,
    },
    {
      id: "uppercase",
      label: "At least one uppercase letter (A-Z)",
      passed: hasUppercase,
    },
    {
      id: "lowercase",
      label: "At least one lowercase letter (a-z)",
      passed: hasLowercase,
    },
    {
      id: "digit",
      label: "At least one number (0-9)",
      passed: hasDigit,
    },
    {
      id: "special",
      label: "At least one special character (!@#$%^&*...)",
      passed: hasSpecial,
    },
    {
      id: "personalInfo",
      label: "Does not contain your name or email username",
      passed: noPersonalInfo,
    },
    {
      id: "denylist",
      label: "Not a commonly breached or weak password",
      passed: notInDenylist,
    },
  ];

  const errors: string[] = [];
  if (!lengthOk) {
    errors.push(
      `Password must be between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters.`
    );
  }
  if (!noWhitespace) {
    errors.push("Password must not contain spaces or whitespace.");
  }
  if (!hasUppercase) {
    errors.push("Password must include at least one uppercase letter.");
  }
  if (!hasLowercase) {
    errors.push("Password must include at least one lowercase letter.");
  }
  if (!hasDigit) {
    errors.push("Password must include at least one number.");
  }
  if (!hasSpecial) {
    errors.push("Password must include at least one special character.");
  }
  if (containsPersonalToken) {
    errors.push("Password must not contain your name or email address.");
  }
  if (inDenylist) {
    errors.push("This password is too common. Choose a more unique password.");
  }

  const valid = hasValue && rules.every((r) => r.passed);

  let score = 0;
  if (hasValue) {
    if (value.length >= MIN_PASSWORD_LENGTH) score += 1;
    if (hasUppercase && hasLowercase) score += 1;
    if (hasDigit && hasSpecial) score += 1;
    if (
      value.length >= 14 &&
      noWhitespace &&
      noPersonalInfo &&
      notInDenylist
    ) {
      score += 1;
    } else if (valid) {
      score = Math.max(score, 3);
    }
    if (!valid && score >= 4) score = 3;
    if (inDenylist || containsPersonalToken) score = Math.min(score, 1);
  }

  const strengthLabel: PasswordStrengthEvaluation["strengthLabel"] = !hasValue
    ? "Too Weak"
    : score <= 1
      ? "Weak"
      : score === 2
        ? "Fair"
        : score === 3
          ? "Good"
          : "Strong";

  return {
    valid,
    score,
    strengthLabel,
    rules,
    errors,
  };
}

export function validatePasswordStrength(
  password: string,
  context?: PasswordContext
): { valid: boolean; errors: string[] } {
  const evaluation = evaluatePasswordStrength(password, context);
  return { valid: evaluation.valid, errors: evaluation.errors };
}
