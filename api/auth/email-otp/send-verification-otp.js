// One of Better Auth's endpoints, served by api/_lib/auth.js. Vercel routes each file by its path.
import { handle } from '../../_lib/auth.js'

/** Email a 6-digit sign-in code: `{ email, type: 'sign-in' }`. 429 with code CODE_LIMIT when too many went out. */
export const POST = handle
