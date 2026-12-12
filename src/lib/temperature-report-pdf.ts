import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import {
  formatReportDate,
  formatTemperatureMeasurement,
  type TemperatureReportPeriod,
  type TemperatureReportRow,
} from "./temperature-report";

export function createTemperatureReportPdf({
  companyName,
  unitLabel,
  period,
  measurementsPerDay,
  generatedAt,
  rows,
}: {
  companyName: string;
  unitLabel: string;
  period: TemperatureReportPeriod;
  measurementsPerDay: number;
  generatedAt: Date;
  rows: TemperatureReportRow[];
}): Blob {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const allUnits = unitLabel === "Todas as Unidades";

  doc.setProperties({
    title: "Relatório de Controle de Temperatura",
    subject: "Controle de temperatura para auditoria e Vigilância Sanitária",
    author: companyName,
    creator: "FranqOS",
  });

  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(15, 45, 85);
  doc.text("RELATÓRIO DE CONTROLE DE TEMPERATURA", 12, 14);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(35, 35, 35);
  doc.text(`Organização: ${companyName}`, 12, 22);
  doc.text(`Unidade: ${unitLabel}`, 12, 27);
  doc.text(`Período analisado: ${formatReportDate(period.startDate)} a ${formatReportDate(period.endDate)} (${period.label})`, 12, 32);
  doc.text(`Meta configurada: ${measurementsPerDay} mediç${measurementsPerDay === 1 ? "ão" : "ões"} por dia`, 12, 37);
  doc.text(`Gerado em: ${generatedAt.toLocaleString("pt-BR")}`, pageWidth - 12, 22, { align: "right" });
  doc.text("Limite de referência: -18 °C", pageWidth - 12, 27, { align: "right" });
  doc.setDrawColor(180, 190, 205);
  doc.line(12, 41, pageWidth - 12, 41);

  const measurementHeadings = Array.from(
    { length: measurementsPerDay },
    (_, index) => `${index + 1}ª Medição`,
  );
  const measurementWidth = (pageWidth - 24 - 22 - (allUnits ? 52 : 38) - 47) / measurementsPerDay;
  const columnStyles: Record<number, { cellWidth: number }> = {
    0: { cellWidth: 22 },
    1: { cellWidth: allUnits ? 52 : 38 },
    [measurementHeadings.length + 2]: { cellWidth: 47 },
  };
  measurementHeadings.forEach((_, index) => {
    columnStyles[index + 2] = { cellWidth: measurementWidth };
  });

  autoTable(doc, {
    startY: 45,
    head: [["Data", "Equipamento / Local", ...measurementHeadings, "Status / Observações"]],
    body: rows.map((row) => [
      formatReportDate(row.date),
      allUnits ? `${row.unitName}\n${row.equipmentName}` : row.equipmentName,
      ...row.measurements.map(formatTemperatureMeasurement),
      row.status,
    ]),
    theme: "grid",
    showHead: "everyPage",
    rowPageBreak: "avoid",
    margin: { top: 14, right: 12, bottom: 29, left: 12 },
    styles: {
      font: "helvetica",
      fontSize: 7,
      cellPadding: 1.6,
      valign: "top",
      textColor: [30, 35, 45],
      lineColor: [190, 198, 210],
      lineWidth: 0.12,
      overflow: "linebreak",
    },
    headStyles: {
      fillColor: [15, 45, 85],
      textColor: [255, 255, 255],
      fontStyle: "bold",
      halign: "center",
      valign: "middle",
      fontSize: 7.5,
    },
    alternateRowStyles: { fillColor: [246, 248, 251] },
    columnStyles,
    didParseCell: (data) => {
      if (data.section === "body" && data.column.index === measurementHeadings.length + 2) {
        const value = String(data.cell.raw);
        if (value.includes("Fora da faixa")) data.cell.styles.textColor = [185, 28, 28];
        else if (value.includes("pendente") || value.includes("Nenhuma")) data.cell.styles.textColor = [160, 95, 10];
      }
    },
    didDrawPage: (data) => {
      if (data.pageNumber > 1) {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8);
        doc.setTextColor(15, 45, 85);
        doc.text(`Controle de Temperatura · ${unitLabel} · ${formatReportDate(period.startDate)} a ${formatReportDate(period.endDate)}`, 12, 9);
      }
    },
  });

  const pageCount = doc.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    doc.setDrawColor(80, 90, 105);
    doc.setLineWidth(0.2);
    doc.line(16, pageHeight - 19, 112, pageHeight - 19);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(45, 50, 60);
    doc.text("Assinatura do Responsável Técnico / Gerente", 16, pageHeight - 14);
    doc.text(`Página ${page} de ${pageCount}`, pageWidth - 12, pageHeight - 10, { align: "right" });
  }

  return doc.output("blob");
}
