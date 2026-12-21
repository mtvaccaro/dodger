// One of Better Auth's endpoints, served by api/_lib/auth.js. Vercel routes each file by its path.
import { handle } from '../_lib/auth.js'

/** The current session and user, or null. Also renews a session that is more than a day old. */
export const GET = handle
