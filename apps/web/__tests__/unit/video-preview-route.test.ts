import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	video: { id: "video", ownerId: "owner" },
	viewable: true,
	signedUrl: "https://storage.example.com/preview.gif?signature=example",
}));

vi.mock("@cap/web-backend", async () => {
	const { Effect, Option } = await import("effect");
	return {
		provideOptionalAuth: (effect: unknown) => effect,
		Storage: {
			getAccessForVideo: () =>
				Effect.succeed([
					{
						headObject: () => Effect.void,
						getSignedObjectUrl: () => Effect.succeed(mocks.signedUrl),
					},
				]),
		},
		Videos: Effect.succeed({
			getByIdForViewing: () =>
				Effect.succeed(
					mocks.viewable ? Option.some([mocks.video]) : Option.none(),
				),
		}),
	};
});

vi.mock("@/lib/loom-preview-gif", () => ({}));
vi.mock("@/lib/server", async () => {
	const { Effect } = await import("effect");
	return { runPromise: Effect.runPromise };
});

import { GET, HEAD } from "@/app/api/video/preview/route";

describe("video preview redirects", () => {
	beforeEach(() => {
		mocks.viewable = true;
	});

	it.each([
		["GET", GET],
		["HEAD", HEAD],
	] as const)(
		"keeps signed preview redirects private for %s",
		async (method, handler) => {
			const response = await handler(
				new NextRequest("https://cap.test/api/video/preview?videoId=video", {
					method,
				}),
			);

			expect(response.status).toBe(302);
			expect(response.headers.get("location")).toBe(mocks.signedUrl);
			expect(response.headers.get("cache-control")).toBe(
				"private, no-store, max-age=0",
			);
		},
	);

	it("keeps the Open Graph fallback when viewing is denied", async () => {
		mocks.viewable = false;
		const response = await GET(
			new NextRequest(
				"https://cap.test/api/video/preview?videoId=video&fallback=og",
			),
		);

		expect(response.status).toBe(302);
		expect(response.headers.get("location")).toBe(
			"https://cap.test/api/video/og?videoId=video",
		);
		expect(response.headers.get("cache-control")).toBe(
			"private, no-store, max-age=0",
		);
	});
});
