import { createHash } from "node:crypto";

type Request = (url: string, init: RequestInit) => Promise<Response>;
const registry = "https://registry.npmjs.org";
const attempts = 36;

export async function waitForRegistryRelease(
	version: string,
	integrity: string,
	request: Request = fetch,
	pause = () => new Promise<void>((resolve) => setTimeout(resolve, 10_000)),
): Promise<string> {
	const get = (url: string) =>
		request(url, {
			redirect: "error",
			signal: AbortSignal.timeout(10_000),
			headers: { "cache-control": "no-cache" },
		});

	for (let attempt = 0; attempt < attempts; attempt++) {
		if (attempt) await pause();
		try {
			const response = await get(`${registry}/@quotumapp%2Fsdk`);
			if (!response.ok) continue;
			const metadata = await response.json();
			const candidate = metadata.versions?.[version];
			if (candidate && candidate.dist.integrity !== integrity)
				throw new Error("The published version differs from the tested tarball");
			const provenance = candidate?.dist.attestations?.url;
			if (metadata["dist-tags"]?.next !== version || typeof provenance !== "string" || !provenance)
				continue;

			const url = new URL(candidate.dist.tarball);
			if (url.origin !== registry) throw new Error("Unexpected npm tarball origin");
			const archive = await get(url.href);
			// A new version can appear in the index before npm serves its archive.
			if ([404, 408, 429].includes(archive.status) || archive.status >= 500) continue;
			if (!archive.ok) throw new Error(`Registry download failed with HTTP ${archive.status}`);
			const digest = createHash("sha512")
				.update(new Uint8Array(await archive.arrayBuffer()))
				.digest("base64");
			if (`sha512-${digest}` !== integrity)
				throw new Error("The registry download differs from the tested tarball");
			return provenance;
		} catch (error) {
			if (!(error instanceof TypeError) && !(error instanceof DOMException)) throw error;
		}
	}
	throw new Error("The next tag, attestation and tested tarball must all be available from npm");
}
