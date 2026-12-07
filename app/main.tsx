import React from "react";
import { createRoot } from "react-dom/client";
import Studio from "./studio";
import { loadSnapshot } from "./showcase";
import "./globals.css";

const root = document.getElementById("root");
if (!root) throw new Error("Trace application root is missing.");
// The showcase build reads its saved reports before the first screen; the normal app skips this.
loadSnapshot().catch(() => {}).finally(() => createRoot(root).render(<React.StrictMode><Studio/></React.StrictMode>));
