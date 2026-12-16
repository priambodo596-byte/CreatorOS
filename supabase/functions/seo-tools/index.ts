import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

import { getCorsHeaders } from "../_shared/cors.ts";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: getCorsHeaders(req) });
  }

  try {
    const authHeader = req.headers.get("Authorization") ?? "";

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_ANON_KEY") ?? "",
      {
        global: { headers: { Authorization: authHeader } },
        auth: { persistSession: false },
      },
    );

    const token = authHeader.startsWith("Bearer ")
      ? authHeader.slice("Bearer ".length).trim()
      : "";
    const { data: { user } } = token
      ? await supabase.auth.getUser(token)
      : { data: { user: null } };
    if (!user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    const body = await req.json();
    const action = body.action;

    switch (action) {
      case "generate-titles": {
        const keyword = (body.keyword as string ?? "").trim();
        const videoTopic = (body.videoTopic as string ?? "").trim();
        const count = Math.min(Math.max(body.count ?? 10, 1), 20);

        if (!keyword || !videoTopic) {
          return new Response(JSON.stringify({ error: "keyword and videoTopic are required" }), {
            status: 400,
            headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
          });
        }

        const titles = generateTitleVariations(keyword, videoTopic, count);

        return new Response(
          JSON.stringify({
            titles,
            keyword,
            source: "template",
            note: "Local template variations, not AI. Scores are a local checklist heuristic.",
            generatedAt: new Date().toISOString(),
          }),
          { status: 200, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } },
        );
      }

      case "generate-tags": {
        const keyword = (body.keyword as string ?? "").trim();
        const videoTitle = (body.videoTitle as string ?? "").trim();
        const count = Math.min(Math.max(body.count ?? 20, 1), 50);

        if (!keyword || !videoTitle) {
          return new Response(JSON.stringify({ error: "keyword and videoTitle are required" }), {
            status: 400,
            headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
          });
        }

        const tags = generateTagVariations(keyword, videoTitle, count);

        return new Response(
          JSON.stringify({
            tags,
            keyword,
            source: "template",
            note: "Local template variations, not AI. Scores are a local checklist heuristic.",
            generatedAt: new Date().toISOString(),
          }),
          { status: 200, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } },
        );
      }

      case "description": {
        const title = (body.title as string ?? "").trim();
        const topic = (body.topic as string ?? "").trim();
        const tone = (body.tone as string ?? "professional").trim();
        const keywords = parseKeywordList(body.keywords);

        if (!title || !topic) {
          return new Response(JSON.stringify({ error: "title and topic are required" }), {
            status: 400,
            headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
          });
        }

        const result = buildDescriptionTemplate(title, topic, keywords, tone);
        return new Response(
          JSON.stringify({
            ...result,
            source: "template",
            note: "Built from a local template using your inputs, not AI. Edit before publishing; bracketed placeholders must be replaced.",
            generatedAt: new Date().toISOString(),
          }),
          { status: 200, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } },
        );
      }

      case "hashtags": {
        const title = (body.title as string ?? "").trim();
        const topic = (body.topic as string ?? "").trim();
        const niche = (body.niche as string ?? "").trim();

        if (!title || !topic) {
          return new Response(JSON.stringify({ error: "title and topic are required" }), {
            status: 400,
            headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
          });
        }

        const hashtags = buildHashtags(title, topic, niche);
        return new Response(
          JSON.stringify({
            hashtags,
            source: "template",
            note: "Derived locally from your title/topic/niche words, not AI. No search-volume or competition data is available, so none is shown.",
            generatedAt: new Date().toISOString(),
          }),
          { status: 200, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } },
        );
      }

      case "chapters": {
        const videoId = (body.videoId as string ?? "").trim();
        if (!videoId) {
          return new Response(JSON.stringify({ error: "videoId is required" }), {
            status: 400,
            headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
          });
        }

        // Honest source only: timestamps already written in the synced
        // video's own description. There is no transcript/scene analysis
        // yet, so we never invent chapter times.
        const { data: video } = await supabase
          .from("youtube_videos")
          .select("video_id, title, description")
          .eq("video_id", videoId)
          .maybeSingle();

        const chapters = video?.description
          ? parseChaptersFromDescription(video.description as string)
          : [];

        return new Response(
          JSON.stringify({
            chapters,
            source: chapters.length > 0 ? "video-description" : "none",
            note: chapters.length > 0
              ? "Parsed from timestamps already present in this video's synced description."
              : video
              ? "No timestamps found in this video's synced description. Automatic chapter detection is not available yet — add chapters manually below."
              : "This video is not in your synced videos, so its description cannot be read. Sync the channel first, or add chapters manually below.",
            generatedAt: new Date().toISOString(),
          }),
          { status: 200, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } },
        );
      }

      default:
        return new Response(JSON.stringify({ error: `Unknown action: ${action}` }), {
          status: 400,
          headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
        });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Internal server error";
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  }
});

// ─── Title Generation ─────────────────────────────────────────────────────────

interface GeneratedTitle {
  title: string;
  seoScore: number;
  reasons: string[];
  characterCount: number;
  wordCount: number;
}

function generateTitleVariations(keyword: string, topic: string, count: number): GeneratedTitle[] {
  const templates = [
    `${capitalize(keyword)}: The Ultimate Guide to ${topic}`,
    `How ${capitalize(topic)} Changed Everything in ${new Date().getFullYear()}`,
    `${capitalize(topic)} — What Nobody Tells You About ${keyword}`,
    `Why ${capitalize(keyword)} Is the Secret to ${topic}`,
    `The Truth About ${capitalize(topic)} (and ${keyword})`,
    `${capitalize(keyword)} Explained: ${topic} for Beginners`,
    `I Tried ${capitalize(topic)} With ${keyword} — Here's What Happened`,
    `${capitalize(topic)}: ${capitalize(keyword)} Edition`,
    `Stop Doing ${capitalize(topic)} Wrong — ${capitalize(keyword)} Done Right`,
    `${capitalize(keyword)} Hacks: ${topic} Secrets Nobody Shares`,
    `The ${capitalize(keyword)} Playbook for ${topic}`,
    `${capitalize(topic)} in ${new Date().getFullYear()}: Is ${capitalize(keyword)} Still Worth It?`,
    `${capitalize(keyword)} vs Everything: ${topic} Showdown`,
    `From Zero to ${capitalize(keyword)}: ${topic} Masterclass`,
    `${capitalize(topic)} Mistakes to Avoid With ${keyword}`,
    `The ${capitalize(keyword)} Strategy That Transformed My ${topic}`,
    `${capitalize(keyword)} 101: Everything You Need to Know About ${topic}`,
    `Why ${capitalize(topic)} Pros Swear by ${keyword}`,
    `${capitalize(keyword)} Myths Busted: ${topic} Edition`,
    `The ${capitalize(topic)} Blueprint: ${capitalize(keyword)} Edition`,
  ];

  const selected = templates.slice(0, count);
  return selected.map((title) => {
    const characterCount = title.length;
    const wordCount = title.split(/\s+/).length;
    const reasons: string[] = [];
    let score = 50;

    if (characterCount >= 40 && characterCount <= 70) {
      score += 20;
      reasons.push("Optimal title length (40-70 chars)");
    } else if (characterCount < 40) {
      score += 10;
      reasons.push("Short and punchy — may be too brief");
    } else {
      score -= 5;
      reasons.push("Title may be truncated in search results (>70 chars)");
    }

    if (/\d/.test(title)) {
      score += 10;
      reasons.push("Contains numbers which boost CTR");
    }

    if (/(how|why|what|when|where|secret|truth|ultimate|guide|mistakes|hack)/i.test(title)) {
      score += 15;
      reasons.push("Uses power words that drive curiosity");
    }

    if (wordCount >= 6 && wordCount <= 12) {
      score += 10;
      reasons.push("Good word count for readability");
    }

    if (title.toLowerCase().includes(keyword.toLowerCase())) {
      score += 10;
      reasons.push("Keyword is present in the title");
    }

    score = Math.min(100, Math.max(20, score));

    return {
      title,
      seoScore: score,
      reasons,
      characterCount,
      wordCount,
    };
  });
}

// ─── Tag Generation ───────────────────────────────────────────────────────────

interface GeneratedTag {
  tag: string;
  relevanceScore: number;
  category: string;
}

function generateTagVariations(keyword: string, title: string, count: number): GeneratedTag[] {
  const kwLower = keyword.toLowerCase();
  const kwCapitalized = capitalize(keyword);
  const titleWords = title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .split(/\s+/)
    .filter((w) => w.length > 3 && w !== kwLower);

  const tagSet = new Map<string, { tag: string; relevanceScore: number; category: string }>();

  // Primary keyword tags
  const primaryTags = [
    kwLower,
    `${kwLower} ${new Date().getFullYear()}`,
    `${kwLower} tutorial`,
    `${kwLower} guide`,
    `${kwLower} tips`,
    `${kwLower} for beginners`,
    `best ${kwLower}`,
    `how to ${kwLower}`,
    `${kwLower} explained`,
    `${kwLower} review`,
  ];

  primaryTags.forEach((tag, i) => {
    tagSet.set(tag, {
      tag,
      relevanceScore: Math.max(70, 98 - i * 3),
      category: "primary",
    });
  });

  // Title-derived tags
  titleWords.slice(0, 10).forEach((word, i) => {
    if (!tagSet.has(word)) {
      tagSet.set(word, {
        tag: word,
        relevanceScore: Math.max(50, 85 - i * 4),
        category: "title-derived",
      });
    }
  });

  // Broad/related tags
  const relatedTags = [
    "youtube",
    "video",
    "tutorial",
    "education",
    "how-to",
    "guide",
    "tips and tricks",
    "step by step",
    "for beginners",
    "explained",
    String(new Date().getFullYear()),
    "trending",
    "viral",
    "must watch",
    "secrets",
    "hacks",
    "pro tips",
    "complete guide",
    "everything you need to know",
    "ultimate",
  ];

  relatedTags.forEach((tag, i) => {
    if (!tagSet.has(tag)) {
      tagSet.set(tag, {
        tag,
        relevanceScore: Math.max(30, 60 - i * 2),
        category: "broad",
      });
    }
  });

  // Long-tail combinations
  const longTail = [
    `${kwLower} ${titleWords[0] ?? "tips"} ${new Date().getFullYear()}`,
    `best ${kwLower} for ${titleWords[1] ?? "beginners"}`,
    `${kwLower} step by step tutorial`,
    `${kwLower} everything you need to know`,
    `learn ${kwLower} from scratch`,
  ];

  longTail.forEach((tag, i) => {
    if (!tagSet.has(tag)) {
      tagSet.set(tag, {
        tag,
        relevanceScore: Math.max(55, 75 - i * 3),
        category: "long-tail",
      });
    }
  });

  return Array.from(tagSet.values()).slice(0, count);
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function capitalize(str: string): string {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

// ─── Description (local template, not AI) ─────────────────────────────────────

function parseKeywordList(raw: unknown): string[] {
  const list = Array.isArray(raw)
    ? raw.map((k) => String(k))
    : typeof raw === "string"
    ? raw.split(",")
    : [];
  return [...new Set(list.map((k) => k.trim()).filter(Boolean))].slice(0, 15);
}

function toHashtag(phrase: string): string {
  const cleaned = phrase
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join("");
  return cleaned ? `#${cleaned}` : "";
}

interface DescriptionResult {
  description: string;
  seoScore: number;
  scoreType: "local-checklist";
  hasTimestamps: boolean;
  hasLinks: boolean;
  hasHashtags: boolean;
  suggestions: string[];
}

function buildDescriptionTemplate(
  title: string,
  topic: string,
  keywords: string[],
  tone: string,
): DescriptionResult {
  const openers: Record<string, string> = {
    professional: `${title}. In this video we cover ${topic} in a clear, structured way.`,
    casual: `Hey everyone! Today we're talking about ${topic} — ${title}.`,
    enthusiastic: `${title}! Let's dive into ${topic} — this one is packed.`,
    educational: `${title}. This lesson explains ${topic} step by step.`,
    entertaining: `${title} — and yes, ${topic} gets interesting fast.`,
    informative: `${title}. Here is what you need to know about ${topic}.`,
    inspirational: `${title}. If ${topic} feels hard right now, this video is for you.`,
  };
  const opener = openers[tone] ?? openers.professional;

  const lines: string[] = [opener, ""];
  if (keywords.length > 0) {
    lines.push("In this video:");
    keywords.forEach((k) => lines.push(`- ${capitalize(k)}`));
    lines.push("");
  }
  lines.push(
    "[Add your chapters here, e.g. 0:00 Intro — timestamps are not generated automatically.]",
    "",
    "Links:",
    "- [Add your link here]",
    "",
    "If this helped, subscribe and turn on notifications so you don't miss the next video.",
    "Tell me in the comments what you want to see next.",
  );
  const hashtags = keywords.map(toHashtag).filter(Boolean).slice(0, 10);
  if (hashtags.length > 0) lines.push("", hashtags.join(" "));

  const description = lines.join("\n");

  // Local checklist score computed from the actual text above.
  const lower = description.toLowerCase();
  const first200 = lower.slice(0, 200);
  const keywordHits = keywords.filter((k) => lower.includes(k.toLowerCase())).length;
  let score = 0;
  const suggestions: string[] = [];
  if (keywords.some((k) => first200.includes(k.toLowerCase()))) score += 20;
  else if (keywords.length > 0) suggestions.push("Put a target keyword in the first 1-2 lines (shown in search results).");
  if (description.length >= 300) score += 20;
  else suggestions.push("Description is short; aim for at least 300 characters of real summary.");
  if (description.length >= 800) score += 15;
  if (keywords.length > 0 && keywordHits === keywords.length) score += 15;
  if (hashtags.length > 0) score += 10;
  else suggestions.push("Add 3-5 relevant hashtags at the end.");
  if (/subscribe/i.test(description)) score += 10;
  suggestions.push("Replace the bracketed placeholders with your real chapters and links before publishing.");
  suggestions.push("Checklist score only measures structure (length, keywords, hashtags, CTA) — it does not predict ranking.");

  return {
    description,
    seoScore: Math.min(100, score),
    scoreType: "local-checklist",
    hasTimestamps: /\d{1,2}:\d{2}/.test(description.replace("0:00 Intro", "")),
    hasLinks: /https?:\/\//.test(description),
    hasHashtags: hashtags.length > 0,
    suggestions,
  };
}

// ─── Hashtags (derived from input words, no invented metrics) ────────────────

interface GeneratedHashtag {
  tag: string;
  relevance: "High" | "Medium" | "Low";
  source: string;
}

const HASHTAG_STOPWORDS = new Set([
  "the", "and", "for", "with", "from", "this", "that", "your", "you",
  "how", "what", "why", "when", "video", "part", "episode",
]);

function buildHashtags(title: string, topic: string, niche: string): GeneratedHashtag[] {
  const out = new Map<string, GeneratedHashtag>();
  const add = (phrase: string, relevance: GeneratedHashtag["relevance"], source: string) => {
    const tag = toHashtag(phrase).replace(/^#/, "");
    if (tag.length >= 3 && !out.has(tag.toLowerCase())) {
      out.set(tag.toLowerCase(), { tag, relevance, source });
    }
  };

  // Whole phrases first: closest to what the video is actually about.
  if (niche) niche.split(",").forEach((n) => add(n.trim(), "High", "niche"));
  add(topic, "High", "topic");
  if (niche && topic) add(`${niche.split(",")[0].trim()} ${topic}`, "High", "niche + topic");

  const words = `${topic} ${title}`
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3 && !HASHTAG_STOPWORDS.has(w));
  [...new Set(words)].slice(0, 12).forEach((w) => add(w, "Medium", "title/topic word"));

  // Adjacent word pairs from the topic read as natural hashtags.
  const topicWords = topic.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
  for (let i = 0; i + 1 < topicWords.length && i < 5; i++) {
    add(`${topicWords[i]} ${topicWords[i + 1]}`, "Medium", "topic phrase");
  }

  ["YouTube", "Tutorial", "HowTo", "Guide", "Tips", "LearnOnYouTube"]
    .forEach((g) => add(g, "Low", "generic"));

  return Array.from(out.values()).slice(0, 30);
}

// ─── Chapters (parse real timestamps from the video description) ─────────────

interface ParsedChapter {
  timestamp: string;
  label: string;
  seconds: number;
}

function parseChaptersFromDescription(description: string): ParsedChapter[] {
  const bySeconds = new Map<number, ParsedChapter>();
  for (const line of description.split("\n")) {
    const m = line.match(/(?:^|\s)(\d{1,2}:\d{2}(?::\d{2})?)\s*[-–—:]?\s+(.+)$/);
    if (!m) continue;
    const timestamp = m[1];
    const label = m[2].trim().replace(/\s+/g, " ");
    if (!label || label.length > 120) continue;
    const parts = timestamp.split(":").map((n) => parseInt(n, 10));
    const seconds = parts.length === 3
      ? parts[0] * 3600 + parts[1] * 60 + parts[2]
      : parts[0] * 60 + parts[1];
    if (!bySeconds.has(seconds)) bySeconds.set(seconds, { timestamp, label, seconds });
  }
  return Array.from(bySeconds.values()).sort((a, b) => a.seconds - b.seconds);
}
