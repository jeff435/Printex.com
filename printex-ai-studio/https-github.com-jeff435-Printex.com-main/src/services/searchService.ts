/**
 * Service for searching parts on the web.
 * Requires SERPAPI_KEY in environment variables.
 */

export async function searchPartsOnline(query: string) {
  const apiKey = process.env.VITE_SERPAPI_KEY;
  if (!apiKey) {
    console.warn("SERPAPI_KEY not found in environment. Web search disabled.");
    return null;
  }

  try {
    // In a real environment, you'd proxy this through your backend to hide the key
    // For this implementation, we assume a backend endpoint exists or we use a proxy
    const response = await fetch(`/api/web-search?q=${encodeURIComponent(query)}`);
    if (!response.ok) return null;
    return await response.json();
  } catch (error) {
    console.error("Web search failed:", error);
    return null;
  }
}
