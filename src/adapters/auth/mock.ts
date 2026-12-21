import type { Auth } from "@/ports/auth";

export class MockAuth implements Auth {
  readonly name = "mock";

  async currentUser(req: Request) {
    if (req.headers.get("x-mock-user") === "none") return null;
    return { id: "mock-user", email: "mock@example.com" };
  }
}
