// One of Better Auth's endpoints, served by api/_lib/auth.js. Vercel routes each file by its path.
import { handle } from '../_lib/auth.js'

/** End this session. */
export const POST = handle
