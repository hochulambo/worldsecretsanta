"use client";

import { Buffer } from "buffer";

if (typeof window !== "undefined") {
  const globalWindow = window as unknown as { Buffer?: typeof Buffer };
  if (!globalWindow.Buffer) globalWindow.Buffer = Buffer;
}
