import { Download, FileSpreadsheet, FileText, RefreshCw, Send } from "lucide-react";
import { motion } from "framer-motion";
import { jsPDF } from "jspdf";
import * as XLSX from "xlsx";
import { DashCard, DashCardHeader, DashCardTitle } from "@/components/dashboard/card";
import { DashBadge } from "@/components/dashboard/badge";
import { reports } from "@/data/dashboard-data";
import { notify } from "@/components/dashboard/toast-host";
import {
  useLiveFailurePredictions,
  useLiveHealthMetrics,
  useLiveMachines,
  useLiveRulTrend,
  useLiveStatCards
} from "@/hooks/use-live-data";

function sanitizeFilename(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function splitText(doc: jsPDF, text: string, width: number) {
  return doc.splitTextToSize(text, width);
}

function measureWrappedHeight(doc: jsPDF, text: string, width: number, lineHeight = 14, paddingTop = 12, paddingBottom = 12) {
  const lines = splitText(doc, text, width);
  return paddingTop + paddingBottom + lines.length * lineHeight;
}

function drawPageHeader(doc: jsPDF, report: (typeof reports)[number], generatedAt: string, pageWidth: number, margin: number) {
  doc.setFillColor(10, 24, 42);
  doc.rect(0, 0, pageWidth, 86, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(20);
  doc.text("CubeAI Industrial Operations Report", margin, 34);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.text(`${report.name} • ${report.type} • Generated ${generatedAt}`, margin, 56);
  doc.setTextColor(226, 232, 240);
  doc.text("Prepared for plant leadership, maintenance, and audit-ready review", margin, 74);
}

function drawSectionHeading(doc: jsPDF, title: string, y: number, margin: number, width: number) {
  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(13.5);
  doc.text(title, margin, y);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.4);
  doc.line(margin, y + 5, margin + width, y + 5);
}

function drawContentBlock(
  doc: jsPDF,
  text: string,
  x: number,
  y: number,
  width: number,
  height: number,
  fillColor: [number, number, number] = [245, 247, 250]
) {
  doc.setFillColor(fillColor[0], fillColor[1], fillColor[2]);
  doc.roundedRect(x, y, width, height, 8, 8, "F");
  const lines = splitText(doc, text, width - 24);
  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.text(lines, x + 12, y + 16);
}

function drawTable(
  doc: jsPDF,
  x: number,
  y: number,
  columns: Array<{ label: string; width: number }>,
  rows: string[][],
  contentWidth: number,
  lineHeight = 14,
  padding = 12,
  headerHeight = 28
) {
  const tableWidth = columns.reduce((sum, column) => sum + column.width, 0);
  const tableX = x;
  const tableY = y;

  const widths = columns.map((column, index) => {
    const usedWidth = columns.slice(0, index).reduce((sum, item) => sum + item.width, 0);
    const remainingWidth = contentWidth - usedWidth;
    return Math.min(column.width, remainingWidth);
  });

  const tableHeight = rows.reduce((sum, row) => {
    const rowHeight = Math.max(
      42,
      ...row.map((value, index) => padding * 2 + splitText(doc, value, widths[index] - padding * 2).length * lineHeight)
    );
    return sum + rowHeight;
  }, headerHeight);

  doc.setDrawColor(210, 216, 224);
  doc.setLineWidth(0.45);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(tableX, tableY, contentWidth, tableHeight, 8, 8, "FD");

  let currentX = tableX;
  let currentY = tableY;

  doc.setFillColor(248, 250, 252);
  doc.setTextColor(71, 85, 105);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);

  widths.forEach((width) => {
    doc.rect(currentX, currentY, width, headerHeight, "S");
    currentX += width;
  });

  currentX = tableX;
  widths.forEach((width, index) => {
    doc.text(columns[index].label, currentX + padding, currentY + 18);
    currentX += width;
  });

  doc.setDrawColor(226, 232, 240);
  doc.line(tableX, currentY + headerHeight, tableX + contentWidth, currentY + headerHeight);

  currentY += headerHeight;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);

  rows.forEach((row, rowIndex) => {
    const rowHeight = Math.max(
      42,
      ...row.map((value, index) => padding * 2 + splitText(doc, value, widths[index] - padding * 2).length * lineHeight)
    );

    doc.setFillColor(rowIndex % 2 === 0 ? 255 : 249, rowIndex % 2 === 0 ? 255 : 250, rowIndex % 2 === 0 ? 255 : 252);
    currentX = tableX;

    widths.forEach((width, index) => {
      doc.rect(currentX, currentY, width, rowHeight, "S");
      doc.setFillColor(rowIndex % 2 === 0 ? 255 : 249, rowIndex % 2 === 0 ? 255 : 250, rowIndex % 2 === 0 ? 255 : 252);
      doc.rect(currentX, currentY, width, rowHeight, "F");
      const lines = splitText(doc, row[index], width - padding * 2);
      doc.text(lines, currentX + padding, currentY + padding + 3);
      currentX += width;
    });

    currentY += rowHeight;
  });

  return currentY;
}

function drawBulletList(doc: jsPDF, items: string[], x: number, y: number, width: number, lineHeight = 15) {
  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);

  items.forEach((item) => {
    const lines = splitText(doc, `• ${item}`, width);
    doc.text(lines, x, y);
    y += lines.length * lineHeight;
  });

  return y;
}

function ensureSpace(doc: jsPDF, currentY: number, requiredHeight: number, footerY: number, pageWidth: number, margin: number, report: (typeof reports)[number], generatedAt: string) {
  if (currentY + requiredHeight <= footerY) {
    return { currentY, pageNumber: 1 };
  }

  doc.addPage();
  drawPageHeader(doc, report, generatedAt, pageWidth, margin);
  return { currentY: 98, pageNumber: 2 };
}

function buildPdfReport(report: (typeof reports)[number], snapshot: ReturnType<typeof getReportSnapshot>) {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 32;
  const contentWidth = pageWidth - margin * 2;
  const footerY = pageHeight - 26;
  const generatedAt = snapshot.generatedAt;

  const indicatorColumns = [
    { label: "Metric", width: 138 },
    { label: "Value", width: 96 },
    { label: "Reference", width: contentWidth - 234 }
  ];

  const machineColumns = [
    { label: "Asset", width: 182 },
    { label: "Status", width: 92 },
    { label: "Health", width: 66 },
    { label: "RUL", width: 84 }
  ];

  drawPageHeader(doc, report, generatedAt, pageWidth, margin);

  let currentY = 104;
  const sectionGap = 28;
  const contentPadding = 12;

  const summaryHeight = measureWrappedHeight(doc, snapshot.summary, contentWidth - 24, 14, 14, 14);
  const summaryBlockHeight = Math.max(58, summaryHeight);
  const summaryLayout = ensureSpace(doc, currentY, summaryBlockHeight + 58, footerY, pageWidth, margin, report, generatedAt);
  currentY = summaryLayout.currentY;

  drawSectionHeading(doc, "Executive Summary", currentY, margin, contentWidth);
  currentY += 20;
  drawContentBlock(doc, snapshot.summary, margin, currentY, contentWidth, summaryBlockHeight);
  currentY += summaryBlockHeight + sectionGap;

  const indicatorsHeight = 34 + indicatorColumns.length * 0;
  const indicatorsLayout = ensureSpace(doc, currentY, 200, footerY, pageWidth, margin, report, generatedAt);
  currentY = indicatorsLayout.currentY;
  drawSectionHeading(doc, "Live Indicators", currentY, margin, contentWidth);
  currentY += 20;
  currentY = drawTable(doc, margin, currentY, indicatorColumns, [
    ["Plant health", `${snapshot.overallHealth}%`, "Current health score"],
    ["Critical assets", String(snapshot.criticalAssets), "Assets requiring immediate attention"],
    ["Average RUL", `${snapshot.averageRul.toFixed(1)} h`, "Estimated remaining useful life"],
    ["Next maintenance", snapshot.nextMaintenance, "Scheduled action window"]
  ], contentWidth);
  currentY += sectionGap;

  const machineTableHeight = 34 + snapshot.machineRows.length * 38;
  const machineLayout = ensureSpace(doc, currentY, machineTableHeight + 40, footerY, pageWidth, margin, report, generatedAt);
  currentY = machineLayout.currentY;
  drawSectionHeading(doc, "Machine Health Overview", currentY, margin, contentWidth);
  currentY += 20;
  currentY = drawTable(doc, margin, currentY, machineColumns, snapshot.machineRows.map((row) => [row.name, row.status, `${row.health}%`, row.rul]), contentWidth);
  currentY += sectionGap;

  const alertsHeight = 24 + snapshot.alerts.length * 18;
  const alertsLayout = ensureSpace(doc, currentY, alertsHeight + 44, footerY, pageWidth, margin, report, generatedAt);
  currentY = alertsLayout.currentY;
  drawSectionHeading(doc, "Maintenance & Predictive Signals", currentY, margin, contentWidth);
  currentY += 20;
  drawContentBlock(doc, snapshot.alerts.join("\n"), margin, currentY, contentWidth, Math.max(58, alertsHeight), [240, 248, 255]);
  currentY += Math.max(58, alertsHeight) + sectionGap;

  const notesHeight = 24 + snapshot.notes.length * 18;
  const notesLayout = ensureSpace(doc, currentY, notesHeight + 44, footerY, pageWidth, margin, report, generatedAt);
  currentY = notesLayout.currentY;
  drawSectionHeading(doc, "Operational Notes", currentY, margin, contentWidth);
  currentY += 20;
  drawContentBlock(doc, snapshot.notes.join("\n"), margin, currentY, contentWidth, Math.max(58, notesHeight), [245, 247, 250]);
  currentY += Math.max(58, notesHeight) + 20;

  if (currentY > footerY - 20) {
    doc.addPage();
    drawPageHeader(doc, report, generatedAt, pageWidth, margin);
    currentY = 98;
  }

  doc.setTextColor(100, 116, 139);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text("Generated by CubeAI • Designed for clean industrial reporting and enterprise review", margin, footerY);

  return doc;
}

function buildXlsxReport(report: (typeof reports)[number], snapshot: ReturnType<typeof getReportSnapshot>) {
  const workbook = XLSX.utils.book_new();

  const summarySheet = XLSX.utils.aoa_to_sheet([
    ["CubeAI Industrial Operations Report"],
    ["Report", report.name],
    ["Type", report.type],
    ["Generated", snapshot.generatedAt],
    [""],
    ["Executive Summary", snapshot.summary],
    [""],
    ["Metric", "Value", "Note"],
    ["Plant health", `${snapshot.overallHealth}%`, "Current health score"],
    ["Critical assets", snapshot.criticalAssets, "Assets requiring immediate attention"],
    ["Average RUL", `${snapshot.averageRul.toFixed(1)} h`, "Estimated remaining useful life"],
    ["Next maintenance", snapshot.nextMaintenance, "Scheduled action window"]
  ]);
  summarySheet["!cols"] = [{ wch: 28 }, { wch: 28 }, { wch: 54 }, { wch: 76 }];
  XLSX.utils.book_append_sheet(workbook, summarySheet, "Summary");

  const machineSheet = XLSX.utils.aoa_to_sheet([
    ["Asset", "Status", "Health", "RUL"],
    ...snapshot.machineRows.map((row) => [row.name, row.status, row.health, row.rul])
  ]);
  machineSheet["!cols"] = [{ wch: 26 }, { wch: 16 }, { wch: 12 }, { wch: 12 }];
  XLSX.utils.book_append_sheet(workbook, machineSheet, "Machine Health");

  const alertsSheet = XLSX.utils.aoa_to_sheet([
    ["Priority", "Signal"],
    ...snapshot.alerts.map((line) => ["Action", line])
  ]);
  alertsSheet["!cols"] = [{ wch: 12 }, { wch: 90 }];
  XLSX.utils.book_append_sheet(workbook, alertsSheet, "Signals");

  const notesSheet = XLSX.utils.aoa_to_sheet([
    ["Note"],
    ...snapshot.notes.map((line) => [line])
  ]);
  notesSheet["!cols"] = [{ wch: 120 }];
  XLSX.utils.book_append_sheet(workbook, notesSheet, "Notes");

  return workbook;
}

function getReportSnapshot(
  liveStatCards: ReturnType<typeof useLiveStatCards>,
  liveRulTrend: ReturnType<typeof useLiveRulTrend>,
  liveHealthMetrics: ReturnType<typeof useLiveHealthMetrics>,
  liveFailurePredictions: ReturnType<typeof useLiveFailurePredictions>,
  liveMachines: ReturnType<typeof useLiveMachines>
) {
  const overallHealth = Math.round(
    liveMachines.reduce((sum, machine) => sum + machine.health, 0) / liveMachines.length
  );
  const criticalAssets = liveMachines.filter((machine) => machine.status === "Critical").length;
  const averageRul = liveRulTrend.reduce((sum, item) => sum + item.hours, 0) / liveRulTrend.length;
  const generatedAt = new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date());

  const nextMaintenance = `${liveMachines[0].name} • ${liveMachines[0].rul}`;
  const summary = `The current plant stability is ${overallHealth}%. Critical attention is focused on ${criticalAssets} asset${criticalAssets === 1 ? "" : "s"}. Live health metrics and predictive signals are consolidated for paper industry operations and maintenance teams.`;

  const machineRows = liveMachines.map((machine) => ({
    name: machine.name,
    status: machine.status,
    health: machine.health,
    rul: machine.rul
  }));

  const alerts = [
    `Priority alert on ${liveMachines.find((machine) => machine.status === "Critical")?.name ?? "critical asset"}`,
    `Current average vibration is ${liveHealthMetrics.find((metric) => metric.label === "Vibration")?.value ?? "—"}`,
    `Latest failure prediction confidence is ${liveFailurePredictions[0]?.confidence ?? 0}% for ${liveFailurePredictions[0]?.machine ?? "primary asset"}`,
    `Live trend indicates ${averageRul.toFixed(1)} hours average remaining useful life`
  ];

  const notes = [
    "Use this report for shift handover, maintenance coordination, and leadership review.",
    "All values are derived from live dashboard telemetry and AI prediction updates.",
    "The report is formatted for clear printing and audit-ready distribution."
  ];

  return {
    generatedAt,
    overallHealth,
    criticalAssets,
    averageRul,
    nextMaintenance,
    summary,
    machineRows,
    alerts,
    notes,
    statCards: liveStatCards,
    liveMachines
  };
}

export default function ReportsPage() {
  const liveStatCards = useLiveStatCards();
  const liveRulTrend = useLiveRulTrend();
  const liveHealthMetrics = useLiveHealthMetrics();
  const liveFailurePredictions = useLiveFailurePredictions();
  const liveMachines = useLiveMachines();
  const snapshot = getReportSnapshot(
    liveStatCards,
    liveRulTrend,
    liveHealthMetrics,
    liveFailurePredictions,
    liveMachines
  );

  const handleDownload = (report: (typeof reports)[number]) => {
    if (report.type === "PDF") {
      const doc = buildPdfReport(report, snapshot);
      doc.save(`${sanitizeFilename(report.name)}.pdf`);
      notify("PDF download started", `${report.name} has been exported as a PDF.`);
      return;
    }

    if (report.type === "XLSX") {
      const workbook = buildXlsxReport(report, snapshot);
      const buffer = XLSX.write(workbook, { bookType: "xlsx", type: "buffer" });
      const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      });
      downloadBlob(`${sanitizeFilename(report.name)}.xlsx`, blob);
      notify("XLSX download started", `${report.name} has been exported as an Excel workbook.`);
      return;
    }

    notify("Download unavailable", `${report.type} format is not supported yet.`);
  };

  const handleExportPDF = () => {
    const pdfReport = reports.find((report) => report.type === "PDF");
    if (!pdfReport) {
      notify("Export unavailable", "No PDF report is configured in the current catalogue.");
      return;
    }

    handleDownload(pdfReport);
  };

  const handleShareSummary = () => {
    notify("Report shared", "Maintenance leadership will receive the latest dashboard summary.");
  };

  return (
    <div className="mt-7 space-y-5">
      <DashCard className="overflow-hidden p-0">
        <div className="bg-gradient-to-r from-slate-950 via-slate-900 to-blue-950 px-6 py-6 text-white">
          <div className="flex flex-col gap-6 xl:flex-row xl:items-end xl:justify-between">
            <div className="max-w-3xl">
              <DashBadge tone="blue" className="bg-white/10 text-white">
                Paper industry reporting hub
              </DashBadge>
              <DashCardTitle className="mt-3 text-2xl text-white">Live AI Reports</DashCardTitle>
              <p className="mt-2 text-sm leading-6 text-slate-200">
                Every report is generated from the current live dashboard values so shift leaders can review real-time plant health, alerts, and maintenance actions in a clean, audit-ready format.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 text-sm font-semibold text-white transition hover:bg-white/20"
                onClick={handleExportPDF}
              >
                <FileText className="h-4 w-4" />
                Export PDF
              </button>
              <button
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-slate-950 transition hover:bg-slate-100"
                onClick={handleShareSummary}
              >
                <Send className="h-4 w-4" />
                Share Summary
              </button>
              <button
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 text-sm font-semibold text-white transition hover:bg-white/20"
                onClick={() => notify("Reports refreshed", "All reports have been updated with the latest AI predictions.")}
              >
                <RefreshCw className="h-4 w-4" />
                Refresh Reports
              </button>
            </div>
          </div>
        </div>
        <div className="grid gap-4 border-t border-slate-100 p-5 md:grid-cols-3">
          <div className="rounded-2xl bg-slate-50 p-4">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">Plant health</p>
            <p className="mt-3 text-2xl font-extrabold text-slate-950">{snapshot.overallHealth}%</p>
            <p className="mt-1 text-sm text-slate-500">Live plant condition derived from the current dashboard telemetry.</p>
          </div>
          <div className="rounded-2xl bg-slate-50 p-4">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">Critical assets</p>
            <p className="mt-3 text-2xl font-extrabold text-slate-950">{snapshot.criticalAssets}</p>
            <p className="mt-1 text-sm text-slate-500">Assets requiring immediate response in the shift plan.</p>
          </div>
          <div className="rounded-2xl bg-slate-50 p-4">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">Next maintenance</p>
            <p className="mt-3 text-sm font-extrabold text-slate-950">{snapshot.nextMaintenance}</p>
            <p className="mt-1 text-sm text-slate-500">The next scheduled intervention tied to current machine condition.</p>
          </div>
        </div>
      </DashCard>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-4">
        {reports.map((report) => {
          const Icon = report.type === "XLSX" ? FileSpreadsheet : FileText;
          return (
            <motion.div key={report.name} whileHover={{ y: -3 }} transition={{ type: "spring", stiffness: 240, damping: 24 }}>
              <DashCard className="h-full p-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="grid h-14 w-14 place-items-center rounded-2xl bg-blue-50 text-blue-600">
                    <Icon className="h-7 w-7" />
                  </div>
                  <DashBadge tone={report.type === "PDF" ? "red" : "green"}>{report.type}</DashBadge>
                </div>
                <h2 className="mt-6 text-lg font-extrabold tracking-[-0.02em] text-slate-950">{report.name}</h2>
                <p className="mt-2 text-sm font-semibold text-slate-500">{report.date} • {report.size}</p>
                <p className="mt-4 text-sm leading-6 text-slate-600">
                  Export uses the current live telemetry and presents a professional, paper-industry-ready summary.
                </p>
                <button
                  className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-blue-700 shadow-sm transition hover:border-blue-200 hover:bg-blue-50"
                  onClick={() => handleDownload(report)}
                >
                  <Download className="h-4 w-4" />
                  Download {report.type}
                </button>
              </DashCard>
            </motion.div>
          );
        })}
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.1fr_0.9fr]">
        <DashCard className="p-5">
          <DashCardHeader className="mb-5">
            <DashCardTitle>Report catalogue</DashCardTitle>
            <DashBadge tone="blue">Generated from live data</DashBadge>
          </DashCardHeader>
          <div className="overflow-x-auto" style={{ scrollbarWidth: "none" }}>
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="text-xs font-semibold text-slate-500">
                <tr>
                  <th className="pb-3">Report</th>
                  <th className="pb-3">Format</th>
                  <th className="pb-3">Generated</th>
                  <th className="pb-3">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reports.map((report) => (
                  <tr key={report.name} className="font-semibold text-slate-800">
                    <td className="py-3">{report.name}</td>
                    <td className="py-3"><DashBadge tone={report.type === "PDF" ? "red" : "green"}>{report.type}</DashBadge></td>
                    <td className="py-3">{report.date}</td>
                    <td className="py-3">
                      <button
                        className="font-extrabold text-blue-700 hover:text-blue-900"
                        onClick={() => handleDownload(report)}
                      >
                        Download
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </DashCard>

        <DashCard className="p-5">
          <DashCardHeader className="mb-5">
            <DashCardTitle>Professional briefing</DashCardTitle>
            <DashBadge tone="orange">Shift-ready</DashBadge>
          </DashCardHeader>
          <div className="space-y-3">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-sm font-semibold text-slate-700">1. Operational priority</p>
              <p className="mt-1 text-sm text-slate-600">Focus on the current critical asset set and align maintenance resources for the next shift.</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-sm font-semibold text-slate-700">2. Live health tracking</p>
              <p className="mt-1 text-sm text-slate-600">All values are refreshed from the live telemetry stream so the exported report matches the dashboard in real time.</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-sm font-semibold text-slate-700">3. Delivery format</p>
              <p className="mt-1 text-sm text-slate-600">PDF exports are generated as real PDF documents, while XLSX exports open as spreadsheet-ready workbooks for analysis.</p>
            </div>
          </div>
        </DashCard>
      </div>
    </div>
  );
}