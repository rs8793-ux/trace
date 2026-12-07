import React from "react";
import { createRoot } from "react-dom/client";
import Studio from "./studio";
import "./globals.css";

const root = document.getElementById("root");
if (!root) throw new Error("Trace application root is missing.");
createRoot(root).render(<React.StrictMode><Studio/></React.StrictMode>);
