"use client";

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "primereact/button";
import { Tag } from "primereact/tag";
import { Paginator } from "primereact/paginator";

import { useIncidents } from "../../features/monitoring/hooks/use-incidents";
import { getIncidentKey } from "../../features/monitoring/services/incident-history.service";
import type { StatusLevel } from "../../features/monitoring/types/monitoring.types";
import { useAppSettings } from "../../features/settings/hooks/use-app-settings";

import Sidebar from "../Dashboard/Sidebar";
import Topbar from "../Dashboard/Topbar";

function getSeverityTag(level: StatusLevel) {
	switch (level) {
		case "HIGH":
			return "danger";
		case "MILD":
			return "warning";
		case "NONE":
			return "success";
		case "ERROR":
			return "danger";
		default:
			return "info";
	}
}

function formatConfidence(confidence: number) {
	const value = Number.isFinite(confidence) ? confidence : 0;
	const normalized = value <= 1 ? value * 100 : value;
	return `${normalized.toFixed(1)}%`;
}

export default function IncidentsPage({ selectedIncidentKey = null }: { selectedIncidentKey?: string | null }) {
	const router = useRouter();
	const { incidents, loading, refresh } = useIncidents();
	const { pageSize, autoRefresh, incidentRefreshSeconds } = useAppSettings();
	const [first, setFirst] = useState(0);
	const selectedIncident = useRef<HTMLElement>(null);
	const lastFocusedKey = useRef<string | null>(null);
	const selectedIndex = selectedIncidentKey
		? incidents.findIndex((incident) => getIncidentKey(incident) === selectedIncidentKey)
		: -1;
	const requestedStart = selectedIndex >= 0 ? Math.floor(selectedIndex / pageSize) * pageSize : first;
	const pageStart = Math.min(
		Math.floor(requestedStart / pageSize) * pageSize,
		Math.max(0, Math.ceil(incidents.length / pageSize) - 1) * pageSize,
	);

	useEffect(() => {
		if (!selectedIncidentKey) {
			lastFocusedKey.current = null;
			return;
		}
		const card = selectedIncident.current;
		if (!card || lastFocusedKey.current === selectedIncidentKey) return;
		lastFocusedKey.current = selectedIncidentKey;
		card.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "center" });
		card.focus({ preventScroll: true });
	}, [selectedIncidentKey, selectedIndex, pageStart]);

	return (
		<div className="dashboard-page min-h-screen bg-black text-white">
			<Sidebar />

			<div className="dashboard-content min-h-screen lg:pl-[280px]">
				<Topbar />

				<main className="mx-auto max-w-[1600px] p-4 lg:p-6">
					<section className="mb-6 flex flex-col gap-4 rounded-xl border border-white/10 bg-black/40 p-4 backdrop-blur-md sm:flex-row sm:items-center sm:justify-between sm:p-6">
						<div>
							<h1 className="m-0 text-2xl font-bold text-slate-200 md:text-3xl">
								Incidentes
							</h1>
							<p className="mt-1 text-sm text-white/60">
								Histórico de alertas e eventos detectados. {autoRefresh ? `Atualização automática a cada ${incidentRefreshSeconds} segundos.` : "Atualização manual."}
							</p>
						</div>

						<Button
							icon="pi pi-refresh"
							label="Atualizar"
							outlined
							onClick={refresh}
							disabled={loading}
						/>
					</section>

					<section className="rounded-xl border border-white/10 bg-black/40 backdrop-blur-md">
						<div className="flex items-center justify-between border-b border-white/5 px-4 py-4 sm:px-6">
							<div className="flex items-center gap-3">
								<i className="pi pi-exclamation-triangle text-sky-400" />
								<h2 className="m-0 text-sm font-semibold text-white">
									Lista de Incidentes
								</h2>
							</div>
							<div className="text-xs text-white/60">
								{loading && !incidents.length
									? "Carregando..."
									: `${incidents.length} item(ns)`}
							</div>
						</div>

						<div className="p-4 sm:p-6">
							{selectedIncidentKey && selectedIndex < 0 && !loading && (
								<p role="status" className="mb-4 text-sm text-white/60">O incidente selecionado não está disponível neste histórico.</p>
							)}
							{!loading && incidents.length === 0 ? (
								<div className="flex flex-col items-center justify-center gap-3 py-14">
									<i className="pi pi-inbox text-4xl text-white/20" />
									<p className="m-0 text-sm text-white/40">
										Nenhum incidente registrado
									</p>
								</div>
							) : null}

							{incidents.length ? (
								<div className="flex flex-col gap-3">
									{incidents.slice(pageStart, pageStart + pageSize).map((incident) => (
										<article
											key={getIncidentKey(incident)}
											id={getIncidentKey(incident) === selectedIncidentKey ? "selected-incident" : undefined}
											ref={getIncidentKey(incident) === selectedIncidentKey ? selectedIncident : undefined}
											tabIndex={getIncidentKey(incident) === selectedIncidentKey ? -1 : undefined}
											aria-label={`Incidente de ${incident.date} às ${incident.time}`}
											className={`incident-card rounded-lg border border-white/10 bg-black/20 p-4 transition hover:border-sky-400/20 hover:bg-black/30 ${getIncidentKey(incident) === selectedIncidentKey ? "incident-card-selected" : ""}`}
										>
											<div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
												<div className="flex flex-wrap items-center gap-3">
													<div className="flex items-center gap-2 font-mono text-xs text-white/70">
														<i className="pi pi-calendar text-sky-400" />
														<span>{incident.date}</span>
													</div>
													<div className="flex items-center gap-2 font-mono text-xs text-white/70">
														<i className="pi pi-clock text-sky-400" />
														<span>{incident.time}</span>
													</div>
													<Tag
														severity={getSeverityTag(incident.severity)}
														value={incident.severity}
													/>
													{getIncidentKey(incident) === selectedIncidentKey && <span className="text-xs font-semibold text-sky-300">Incidente selecionado</span>}
												</div>

												<div className="flex flex-wrap items-center gap-4 text-xs text-white/70">
													<div className="flex items-center gap-2">
														<i className="pi pi-percentage text-sky-400" />
														<span>{formatConfidence(incident.confidence)}</span>
													</div>
													<div className="flex items-center gap-2">
														<i className="pi pi-eye text-sky-400" />
														<span>{incident.detections} detecção(ões)</span>
													</div>
												</div>
											</div>

											{incident.message ? (
												<p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-white/70">
													{incident.message}
												</p>
											) : null}
										</article>
									))}
								</div>
							) : null}
						</div>
						{incidents.length > pageSize && (
							<Paginator first={pageStart} rows={pageSize} totalRecords={incidents.length} onPageChange={(event) => {
								setFirst(event.first);
								if (selectedIncidentKey) router.replace("/incidents", { scroll: false });
							}} />
						)}
					</section>
				</main>
			</div>
		</div>
	);
}

