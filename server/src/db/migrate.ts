import { openDatabase } from "./index.js";
import { env } from "../config/env.js";

const db = openDatabase();
console.log(`Database ready at ${env.DATABASE_PATH}`);
db.close();
