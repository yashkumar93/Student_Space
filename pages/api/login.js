import { createLoginHandler } from '../../server/login.js';

export const config = { api: { bodyParser: false } };

export default createLoginHandler(process.env);
