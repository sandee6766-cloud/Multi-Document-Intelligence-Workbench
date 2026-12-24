import fs from "node:fs";
import path from "node:path";
import { makePdf } from "./makePdf.js";

const out = path.resolve(import.meta.dirname, "../../../sample-documents/board-resolution.pdf");
fs.writeFileSync(
  out,
  makePdf([
    [
      "BOARD RESOLUTION (SYNTHETIC TEST DATA)",
      "",
      "Company: Northstar Components Pvt. Ltd.",
      "Registered address: 12 Lake View Road, Indore",
      "Meeting date: 2025-10-15",
    ],
    [
      "Resolution 2: Approval of supplier application",
      "Annual revenue: INR 5,000,000",
      "License No: LIC-2048",
      "Authorised signatory: A. Mehta (fictional)",
    ],
  ]),
);
console.log(`Wrote ${out}`);
