export const FREEZER_SAFE_LIMIT_C = -18;

export type TemperatureReportPeriodMode = "15" | "30" | "custom";

export type TemperatureReportPeriod = {
  startDate: string;
  endDate: string;
  days: number;
  label: string;
  fileSuffix: string;
};

export type TemperatureReportUnit = {
  id: string;
  name: string;
  freezer_count: number | null;
  measurement_schedules: string[] | null;
};

export type TemperatureExecution = {
  id: string;
  checklist_id: string;
  unit_id: string;
  user_id: string | null;
  execution_date: string;
  completed_at: string | null;
  created_at: string;
  answers_data: unknown;
};

export type TemperatureMeasurement = {
  temperature: number | null;
  off: boolean;
  savedAt: string | null;
  schedule: string;
  responsibleName: string;
};

export type TemperatureReportRow = {
  unitId: string;
  unitName: string;
  date: string;
  equipmentIndex: number;
  equipmentName: string;
  measurements: Array<TemperatureMeasurement | null>;
  status: string;
  overflow: number;
};

function parseIsoDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date;
}

export function toLocalIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function resolveTemperatureReportPeriod(
  mode: TemperatureReportPeriodMode,
  customStart: string,
  customEnd: string,
  now = new Date(),
): TemperatureReportPeriod {
  if (mode === "custom") {
    const start = parseIsoDate(customStart);
    const end = parseIsoDate(customEnd);
    if (!start || !end) throw new Error("Informe uma data inicial e uma data final válidas.");
    if (start.getTime() > end.getTime()) throw new Error("A data inicial deve ser anterior ou igual à data final.");
    const days = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
    return {
      startDate: customStart,
      endDate: customEnd,
      days,
      label: "Período personalizado",
      fileSuffix: `${customStart}-a-${customEnd}`,
    };
  }

  const days = Number(mode);
  const endDate = toLocalIsoDate(now);
  const end = parseIsoDate(endDate);
  if (!end) throw new Error("Não foi possível determinar a data final do relatório.");
  const start = new Date(end.getTime() - (days - 1) * 86_400_000);
  const startDate = start.toISOString().slice(0, 10);
  return {
    startDate,
    endDate,
    days,
    label: `Últimos ${days} dias`,
    fileSuffix: `${days}dias`,
  };
}

export function listReportDates(startDate: string, endDate: string): string[] {
  const start = parseIsoDate(startDate);
  const end = parseIsoDate(endDate);
  if (!start || !end || start.getTime() > end.getTime()) return [];
  const dates: string[] = [];
  for (let time = start.getTime(); time <= end.getTime(); time += 86_400_000) {
    dates.push(new Date(time).toISOString().slice(0, 10));
  }
  return dates;
}

export function formatReportDate(value: string): string {
  const [year, month, day] = value.split("-");
  return year && month && day ? `${day}/${month}/${year}` : value;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function normalizeTemperature(value: unknown): number | null {
  if (value === "" || value === null || value === undefined) return null;
  const parsed = Number(String(value).replace(",", ".").trim());
  return Number.isFinite(parsed) ? parsed : null;
}

function measurementStatus(measurements: TemperatureMeasurement[], target: number, overflow: number): string {
  const missing = Math.max(0, target - measurements.length);
  const unsafe = measurements
    .map((measurement, index) => ({ measurement, index }))
    .filter(({ measurement }) => !measurement.off && measurement.temperature !== null && measurement.temperature > FREEZER_SAFE_LIMIT_C)
    .map(({ index }) => `${index + 1}ª`);
  const parts: string[] = [];

  if (unsafe.length) parts.push(`Fora da faixa ideal (> -18 °C): ${unsafe.join(", ")}`);
  if (missing) {
    parts.push(
      measurements.length === 0
        ? `Nenhuma medição registrada (${missing} pendente${missing === 1 ? "" : "s"})`
        : `${missing} mediç${missing === 1 ? "ão pendente" : "ões pendentes"}`,
    );
  }
  if (overflow) parts.push(`${overflow} registro${overflow === 1 ? "" : "s"} além da meta`);

  if (!parts.length) {
    const offCount = measurements.filter((measurement) => measurement.off).length;
    if (offCount === measurements.length) return "Equipamento desligado em todas as medições";
    if (offCount) return `Dentro da faixa ideal; desligado em ${offCount} mediç${offCount === 1 ? "ão" : "ões"}`;
    return "Dentro da faixa ideal";
  }
  return parts.join("; ");
}

export function buildTemperatureReportRows({
  units,
  executions,
  freezerItemIds,
  responsibleNames,
  period,
  measurementsPerDay,
}: {
  units: TemperatureReportUnit[];
  executions: TemperatureExecution[];
  freezerItemIds: Record<string, string[]>;
  responsibleNames: Record<string, string>;
  period: TemperatureReportPeriod;
  measurementsPerDay: number;
}): TemperatureReportRow[] {
  const target = Math.max(1, Math.min(4, Math.round(measurementsPerDay)));
  const unitById = new Map(units.map((unit) => [unit.id, unit]));
  const dates = listReportDates(period.startDate, period.endDate);
  const validDates = new Set(dates);
  const collected = new Map<string, Array<TemperatureMeasurement & { scheduleOrder: number }>>();

  for (const execution of executions) {
    const unit = unitById.get(execution.unit_id);
    if (!unit || !validDates.has(execution.execution_date)) continue;
    const answers = asRecord(execution.answers_data);
    if (!answers) continue;
    const itemIds = freezerItemIds[execution.checklist_id] ?? [];
    const schedules = unit.measurement_schedules ?? [];
    const freezerCount = Math.max(0, unit.freezer_count ?? 0);

    for (const itemId of itemIds) {
      const answer = asRecord(answers[itemId]);
      if (!answer) continue;
      const savedSchedules = asRecord(answer.schedules);
      const entries = savedSchedules && Object.keys(savedSchedules).length
        ? Object.entries(savedSchedules)
        : [["Conferência", answer] as const];

      for (const [schedule, rawEntry] of entries) {
        const entry = asRecord(rawEntry);
        if (!entry) continue;
        const temperatures = Array.isArray(entry.temps) ? entry.temps : [];
        const offValues = Array.isArray(entry.off) ? entry.off : [];
        const savedAt =
          typeof entry.saved_at === "string"
            ? entry.saved_at
            : execution.completed_at ?? execution.created_at ?? null;
        const configuredOrder = schedules.indexOf(schedule);
        const scheduleOrder = configuredOrder >= 0 ? configuredOrder : Number.MAX_SAFE_INTEGER;
        const responsibleName = execution.user_id
          ? responsibleNames[execution.user_id] ?? "Responsável não identificado"
          : "Responsável não identificado";

        for (let equipmentIndex = 0; equipmentIndex < freezerCount; equipmentIndex += 1) {
          const off = offValues[equipmentIndex] === true;
          const temperature = off ? null : normalizeTemperature(temperatures[equipmentIndex]);
          if (!off && temperature === null) continue;
          const key = `${execution.unit_id}|${execution.execution_date}|${equipmentIndex}`;
          const list = collected.get(key) ?? [];
          list.push({ temperature, off, savedAt, schedule, responsibleName, scheduleOrder });
          collected.set(key, list);
        }
      }
    }
  }

  const rows: TemperatureReportRow[] = [];
  for (const date of dates) {
    for (const unit of units) {
      const freezerCount = Math.max(0, unit.freezer_count ?? 0);
      for (let equipmentIndex = 0; equipmentIndex < freezerCount; equipmentIndex += 1) {
        const key = `${unit.id}|${date}|${equipmentIndex}`;
        const sorted = (collected.get(key) ?? []).sort((a, b) => {
          if (a.scheduleOrder !== b.scheduleOrder) return a.scheduleOrder - b.scheduleOrder;
          const aTime = a.savedAt ? Date.parse(a.savedAt) : 0;
          const bTime = b.savedAt ? Date.parse(b.savedAt) : 0;
          return aTime - bTime;
        });
        const shown = sorted.slice(0, target);
        const measurements = shown.map(({ scheduleOrder: _scheduleOrder, ...measurement }) => measurement);
        const padded: Array<TemperatureMeasurement | null> = [...measurements];
        while (padded.length < target) padded.push(null);
        const overflow = Math.max(0, sorted.length - target);
        rows.push({
          unitId: unit.id,
          unitName: unit.name,
          date,
          equipmentIndex,
          equipmentName: `Freezer ${equipmentIndex + 1}`,
          measurements: padded,
          status: measurementStatus(measurements, target, overflow),
          overflow,
        });
      }
    }
  }
  return rows;
}

export function formatTemperatureMeasurement(measurement: TemperatureMeasurement | null): string {
  if (!measurement) return "Pendente";
  const reading = measurement.off
    ? "Desligado"
    : `${(measurement.temperature ?? 0).toLocaleString("pt-BR", {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      })} °C`;
  const parsed = measurement.savedAt ? new Date(measurement.savedAt) : null;
  const time = parsed && !Number.isNaN(parsed.getTime())
    ? parsed.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
    : "Horário não informado";
  return `${reading}\n${time} · ${measurement.responsibleName}`;
}

export function temperatureReportFilename(unitName: string, period: TemperatureReportPeriod): string {
  const slug = unitName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "unidade";
  return `relatorio-temperatura-${slug}-${period.fileSuffix}.pdf`;
}
