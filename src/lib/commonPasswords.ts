/**
 * The too-common password block — SERVER ONLY (used by the
 * sign-up and password-reset routes).
 *
 * A password of 12+ characters can still be trivially guessable
 * ("passwordpassword", "123456789012"). This blocks the most
 * common passwords outright, plus passwords built from a repeated
 * pattern ("testtesttest", "abcabcabcabc") or one character
 * repeated ("aaaaaaaaaaaa").
 *
 * The list is the well-known worst passwords (rockyou / NordPass
 * top lists), kept to the ones that can pass the 12-character
 * minimum — shorter famous ones are listed too, so the check
 * stays right if it is ever used on its own.
 */

const COMMON_PASSWORDS = new Set([
  "password",
  "123456",
  "123456789",
  "12345678",
  "qwerty",
  "abc123",
  "football",
  "monkey",
  "letmein",
  "dragon",
  "master",
  "sunshine",
  "princess",
  "shadow",
  "superman",
  "michael",
  "jesus",
  "passwordpassword",
  "123456789012",
  "1234567890ab",
  "123456789987",
  "123456789101",
  "123456789000",
  "123456789abc",
  "1234567890qw",
  "123123123123",
  "121212121212",
  "111111111111",
  "000000000000",
  "000000000001",
  "777777777777",
  "aaaaaaaaaaaa",
  "zzzzzzzzzzzz",
  "abcdefghijkl",
  "abcdefghijklm",
  "098765432109",
  "qwertyuiop12",
  "qwertyuiopas",
  "qwerty123456",
  "qazwsxedcrfv",
  "1qaz2wsx3edc",
  "1q2w3e4r5t6y",
  "q1w2e3r4t5y6",
  "asdfghjkl123",
  "zxcvbnm12345",
  "poiuytrewq12",
  "lkjhgfdsa123",
  "mnbvcxz12345",
  "1234qwerasdf",
  "qwer1234asdf",
  "passw0rd1234",
  "password12345",
  "password123456",
  "passpass1234",
  "changeme1234",
  "welcome123456",
  "adminadmin123",
  "letmeinletmein",
  "trustno12345",
  "secret123456",
  "master123456",
  "shadow123456",
  "batman123456",
  "spiderman123",
  "starwars1234",
  "whatever1234",
  "freedom12345",
  "hellohello12",
  "cheese123456",
  "computer1234",
  "michelle1234",
  "jessica12345",
  "jennifer1234",
  "buster123456",
  "thomas123456",
  "robert123456",
  "daniel123456",
  "daniel12345",
  "jordan123456",
  "taylor123456",
  "matthew12345",
  "joshua123456",
  "andrew123456",
  "charlie12345",
  "george123456",
  "diamond12345",
  "golden123456",
  "silver123456",
  "killer123456",
  "football1234",
  "iloveyou1234",
  "monkey123456",
  "dragon123456",
  "sunshine1234",
  "princess1234",
  "superman1234",
  "michael12345",
  "liverpool123",
  "arsenal12345",
  "chelsea12345",
  "manchester12",
  "barcelona123",
  "realmadrid12",
  "nigeria12345",
  "lagos1234567",
  "abuja1234567",
  "africa123456",
  "jesus1234567",
  "godbless1234",
  "blessed12345",
  "faith1234567",
  "hope12345678",
  "love12345678",
  "money1234567",
  "success12345",
  "victory12345",
  "winner123456",
  "champion1234",
]);

/** True when the password is one character repeated. */
function isRepeatedCharacter(password: string): boolean {
  return password.length > 0 && [...password].every((c) => c === password[0]);
}

/**
 * True when the whole password is a short piece repeated, e.g.
 * "testtesttest" or "abcabcabcabc" — a pattern a guesser tries
 * early. The piece must be 2–6 characters and repeat at least
 * twice to fill the password.
 */
function isRepeatedPattern(password: string): boolean {
  const lower = password.toLowerCase();
  for (let len = 2; len <= 6; len += 1) {
    if (lower.length % len !== 0 || lower.length / len < 2) continue;
    const piece = lower.slice(0, len);
    if (piece.repeat(lower.length / len) === lower) return true;
  }
  return false;
}

/** True when the password is too common to allow. Case-insensitive. */
export function isCommonPassword(password: string): boolean {
  const lower = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) return true;
  if (lower.includes("password")) return true;
  if (isRepeatedCharacter(password)) return true;
  if (isRepeatedPattern(password)) return true;
  return false;
}
