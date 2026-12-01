import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

// Redirects signed-out visitors away from /app. This is a UX convenience
// only: the real access control is in the Convex functions, which reject
// any call without a valid Clerk token no matter where it comes from.
const isAppRoute = createRouteMatcher(["/app(.*)"]);

export default clerkMiddleware(async (auth, req) => {
  if (isAppRoute(req)) await auth.protect();
});

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
