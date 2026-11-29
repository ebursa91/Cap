import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	view: "allowed",
	select: vi.fn(),
}));

vi.mock("@cap/database", () => ({ db: () => ({ select: mocks.select }) }));
vi.mock("@cap/database/schema", () => ({
	organizations: {
		id: "organization.id",
		ownerId: "organization.ownerId",
		customDomain: "organization.customDomain",
		domainVerified: "organization.domainVerified",
	},
	sharedVideos: {
		videoId: "sharedVideo.videoId",
		organizationId: "sharedVideo.organizationId",
	},
}));
vi.mock("@cap/web-backend", async () => {
	const { Policy } = await import("@cap/web-domain");
	const { Effect, Option } = await import("effect");
	return {
		provideOptionalAuth: (effect: unknown) => effect,
		Videos: Effect.succeed({
			getByIdForViewing: (id: string) => {
				if (mocks.view === "denied") {
					return Effect.fail(new Policy.PolicyDeniedError());
				}
				if (mocks.view === "missing") return Effect.succeed(Option.none());
				return Effect.succeed(Option.some([{ id, ownerId: "owner" }]));
			},
		}),
	};
});
vi.mock("@/lib/server", async () => {
	const { Effect } = await import("effect");
	return { runPromise: Effect.runPromise };
});

import { GET } from "@/app/api/video/domain-info/route";

describe("video domain information", () => {
	const request = () =>
		new NextRequest("https://cap.test/api/video/domain-info?videoId=video");

	beforeEach(() => {
		mocks.view = "allowed";
		mocks.select.mockReset();
	});

	it.each(["missing", "denied"])(
		"returns not found for %s videos",
		async (view) => {
			mocks.view = view;
			const response = await GET(request());

			expect(response.status).toBe(404);
			expect(await response.json()).toEqual({ error: "Video not found" });
			expect(mocks.select).not.toHaveBeenCalled();
		},
	);

	it("returns the configured domain to a viewer who can access the video", async () => {
		const domain = { customDomain: "video.example.com", domainVerified: true };
		mocks.select
			.mockReturnValueOnce({
				from: () => ({
					where: () => ({
						limit: async () => [{ organizationId: "organization" }],
					}),
				}),
			})
			.mockReturnValueOnce({
				from: () => ({ where: () => ({ limit: async () => [domain] }) }),
			});

		const response = await GET(request());

		expect(response.status).toBe(200);
		expect(response.headers.get("cache-control")).toBe("private, no-store");
		expect(await response.json()).toEqual(domain);
	});
});
