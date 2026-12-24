import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { waitForRegistryRelease } from "../scripts/release-registry.js";

const version = "0.1.0-rc.2";
const tarball = `https://registry.npmjs.org/@quotumapp/sdk/-/sdk-${version}.tgz`;
const provenance = "https://registry.npmjs.org/-/npm/v1/attestations/example";
const integrity = `sha512-${createHash("sha512").update("archive").digest("base64")}`;
const noDelay = async () => {};

function metadata(overrides: { integrity?: string; tarball?: string } = {}) {
	const dist = { tarball, integrity, attestations: { url: provenance }, ...overrides };
	return Response.json({ "dist-tags": { next: version }, versions: { [version]: { dist } } });
}

test("rechecks the index and archive when npm publishes metadata before the download", async () => {
	let reads = 0;
	let downloads = 0;
	const result = await waitForRegistryRelease(
		version,
		integrity,
		async (url, init) => {
			expect(init.redirect).toBe("error");
			if (url === tarball) {
				downloads++;
				return downloads === 1 ? new Response(null, { status: 404 }) : new Response("archive");
			}
			reads++;
			return metadata();
		},
		noDelay,
	);
	expect(result).toBe(provenance);
	expect([reads, downloads]).toEqual([2, 2]);
});

test("refuses a different origin, registry digest or downloaded archive without retrying", async () => {
	for (const [index, reason] of [
		[metadata({ tarball: "https://example.test/other.tgz" }), "origin"],
		[metadata({ integrity: "sha512-other" }), "published version differs"],
		[metadata(), "download differs"],
	] as const) {
		let retries = 0;
		const check = waitForRegistryRelease(
			version,
			integrity,
			async (url) => (url === tarball ? new Response("different") : index),
			async () => {
				retries++;
			},
		);
		await expect(check).rejects.toThrow(reason);
		expect(retries).toBe(0);
	}
});

test("a missing archive exhausts the bounded verification window", async () => {
	let downloads = 0;
	const check = waitForRegistryRelease(
		version,
		integrity,
		async (url) => {
			if (url !== tarball) return metadata();
			downloads++;
			return new Response(null, { status: 404 });
		},
		noDelay,
	);
	await expect(check).rejects.toThrow("must all be available");
	expect(downloads).toBe(36);
});
