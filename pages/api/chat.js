import { createStudyHandler } from '../../server/handler.js';

export const config = { api: { bodyParser: false } };

export default createStudyHandler(process.env);
