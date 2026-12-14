import { Link } from "@tanstack/react-router";

const sections = [
    { id: "players", label: "Player Stats", to: "/stats" },
    { id: "rank", label: "Rank & LP", to: "/stats/rank-history" },
    { id: "meta", label: "VN Meta", to: "/meta/vn" },
] as const;

export function StatsSectionNav({ active }: { active: (typeof sections)[number]["id"] }) {
    return (
        <nav aria-label="TFT statistics" className="flex flex-wrap gap-5 border-b border-white/10">
            {sections.map(section => <Link key={section.id} to={section.to} aria-current={section.id === active ? "true" : undefined}
                className={`-mb-px border-b-2 px-1 py-2 text-sm font-semibold outline-offset-4 focus-visible:outline-2 focus-visible:outline-amber-300 ${section.id === active ? "border-amber-400 text-amber-300" : "border-transparent text-gray-400 hover:text-gray-100"}`}>
                {section.label}
            </Link>)}
        </nav>
    );
}
