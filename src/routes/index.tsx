import { createFileRoute, redirect } from "@tanstack/react-router";

// NEXUS is an app, not a brochure: the home address opens the app (or sign-in).
export const Route = createFileRoute("/")({
  beforeLoad: () => {
    throw redirect({ to: "/app" });
  },
  head: () => ({
    meta: [
      { title: "NEXUS — تواصل بلا حدود" },
      { name: "description", content: "مجتمعك العربي للمراسلة والمكالمات الصوتية والمرئية والسيرفرات." },
      { property: "og:title", content: "NEXUS — تواصل بلا حدود" },
      { property: "og:description", content: "مجتمعك العربي للمراسلة والمكالمات الصوتية والمرئية والسيرفرات." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: () => null,
});
