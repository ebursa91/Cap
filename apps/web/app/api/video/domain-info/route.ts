import { db } from "@cap/database";
import { organizations, sharedVideos } from "@cap/database/schema";
import { provideOptionalAuth, Videos } from "@cap/web-backend";
import { Video } from "@cap/web-domain";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import type { NextRequest } from "next/server";
import { runPromise } from "@/lib/server";

const privateHeaders = { "Cache-Control": "private, no-store" };

export async function GET(request: NextRequest) {
	const { searchParams } = request.nextUrl;
	const videoId = searchParams.get("videoId");

	if (!videoId) {
		return Response.json(
			{ error: "Video ID is required" },
			{ status: 400, headers: privateHeaders },
		);
	}

	try {
		const viewableVideo = await Effect.flatMap(Videos, (videos) =>
			videos.getByIdForViewing(Video.VideoId.make(videoId)),
		).pipe(
			Effect.catchTag("PolicyDenied", () => Effect.succeed(Option.none())),
			Effect.catchTag("VerifyVideoPasswordError", () =>
				Effect.succeed(Option.none()),
			),
			provideOptionalAuth,
			runPromise,
		);
		if (Option.isNone(viewableVideo)) {
			return Response.json(
				{ error: "Video not found" },
				{ status: 404, headers: privateHeaders },
			);
		}
		const [video] = viewableVideo.value;

		// Check if the video is shared with a space
		const sharedVideo = await db()
			.select({
				organizationId: sharedVideos.organizationId,
			})
			.from(sharedVideos)
			.where(eq(sharedVideos.videoId, video.id))
			.limit(1);

		let organizationId = null;
		if (
			sharedVideo.length > 0 &&
			sharedVideo[0] &&
			sharedVideo[0].organizationId
		) {
			organizationId = sharedVideo[0].organizationId;
		}

		if (organizationId) {
			const organization = await db()
				.select({
					customDomain: organizations.customDomain,
					domainVerified: organizations.domainVerified,
				})
				.from(organizations)
				.where(eq(organizations.id, organizationId))
				.limit(1);

			if (
				organization.length > 0 &&
				organization[0] &&
				organization[0].customDomain
			) {
				return Response.json(
					{
						customDomain: organization[0].customDomain,
						domainVerified: organization[0].domainVerified || false,
					},
					{ headers: privateHeaders },
				);
			}
		}

		const ownerOrganizations = await db()
			.select({
				customDomain: organizations.customDomain,
				domainVerified: organizations.domainVerified,
			})
			.from(organizations)
			.where(eq(organizations.ownerId, video.ownerId))
			.limit(1);

		if (
			ownerOrganizations.length > 0 &&
			ownerOrganizations[0] &&
			ownerOrganizations[0].customDomain
		) {
			return Response.json(
				{
					customDomain: ownerOrganizations[0].customDomain,
					domainVerified: ownerOrganizations[0].domainVerified || false,
				},
				{ headers: privateHeaders },
			);
		}

		return Response.json(
			{ customDomain: null, domainVerified: false },
			{ headers: privateHeaders },
		);
	} catch (error) {
		console.error("Error fetching domain info:", error);
		return Response.json(
			{ error: "Internal server error" },
			{ status: 500, headers: privateHeaders },
		);
	}
}
