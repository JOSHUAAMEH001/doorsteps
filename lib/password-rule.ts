/**
 * New-password rule. Must match Supabase → Authentication → Sign In / Providers → Email
 * ("Minimum password length" and "Password requirements: lowercase, uppercase, digits and symbols").
 * Logging in is never limited by this, so people with older passwords can still sign in.
 */
export const MIN_PASSWORD_LENGTH = 10

export const PASSWORD_HINT = `Use ${MIN_PASSWORD_LENGTH}+ characters with a capital letter, a small letter, a number and a symbol.`

/** Returns a plain-language problem, or null when the password meets the rule. */
export function passwordProblem(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`
  if (!/[a-z]/.test(password)) return "Add a small letter (a–z) to your password."
  if (!/[A-Z]/.test(password)) return "Add a capital letter (A–Z) to your password."
  if (!/[0-9]/.test(password)) return "Add a number (0–9) to your password."
  if (!/[^A-Za-z0-9]/.test(password)) return "Add a symbol (for example ! @ # $) to your password."
  return null
}
