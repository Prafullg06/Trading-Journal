// All requests to the server. A failed one throws an Error with a message for the user.

export class SignedOut extends Error {}

export async function api(method, path, data) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: { "X-Requested-With": "journal", ...(data ? { "Content-Type": "application/json" } : {}) },
      body: data ? JSON.stringify(data) : undefined,
    });
  } catch {
    throw new Error("Can't reach the journal. Check your connection and try again.");
  }
  const answer = await response.json().catch(() => ({}));
  if (response.ok) return answer;
  const message = answer.error || "Something went wrong. Try again.";
  if (response.status === 401) {
    // The session ended: main.js shows the sign-in page. A wrong password also answers 401.
    if (path.startsWith("/auth/")) throw new Error(message);
    window.dispatchEvent(new Event("signed-out"));
    throw new SignedOut(message);
  }
  throw new Error(message);
}
