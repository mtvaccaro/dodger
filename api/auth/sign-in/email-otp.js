// One of Better Auth's endpoints, served by api/_lib/auth.js. Vercel routes each file by its path.
import { handle } from '../../_lib/auth.js'

/** Sign in (or sign up) with the emailed code: `{ email, otp }`. The session token comes back in `set-auth-token`. */
export const POST = handle
