import { ConvexError } from "convex/values";

// Convex sends our ConvexError messages to the client as `data`; anything
// else is an unexpected server error and gets a generic message.
export function errorMessage(e: unknown): string {
  if (e instanceof ConvexError) return String(e.data);
  return "Something went wrong. Please try again.";
}
