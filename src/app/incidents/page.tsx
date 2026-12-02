import Main from "../../components/Incidents/Main";
import Footer from "../../components/Layout/Footer";

export default async function IncidentsPage({ searchParams }: {
	searchParams: Promise<{ incident?: string | string[] }>;
}) {
	const { incident } = await searchParams;
	return (
		<div>
			<Main selectedIncidentKey={typeof incident === "string" ? incident : null} />
			<Footer dashboard />
		</div>
	);
}

