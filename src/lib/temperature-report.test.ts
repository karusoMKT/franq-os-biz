import { describe, expect, test } from "bun:test";
import {
  buildTemperatureReportRows,
  formatTemperatureMeasurement,
  resolveTemperatureReportPeriod,
  temperatureReportFilename,
  type TemperatureExecution,
  type TemperatureReportUnit,
} from "./temperature-report";

const unit: TemperatureReportUnit = {
  id: "store-a",
  name: "Loja Centro",
  freezer_count: 2,
  measurement_schedules: ["08:00", "14:00", "20:00"],
};

function execution(answersData: unknown): TemperatureExecution {
  return {
    id: "execution-a",
    checklist_id: "checklist-a",
    unit_id: "store-a",
    user_id: "user-maria",
    execution_date: "2026-12-12",
    completed_at: "2026-12-12T23:00:00.000Z",
    created_at: "2026-12-12T11:00:00.000Z",
    answers_data: answersData,
  };
}

describe("temperature audit report", () => {
  test("quick periods include today and exactly 15 or 30 calendar days", () => {
    const now = new Date(2026, 11, 12, 12);
    const fifteen = resolveTemperatureReportPeriod("15", "", "", now);
    const thirty = resolveTemperatureReportPeriod("30", "", "", now);
    expect(fifteen.startDate).toBe("2026-11-28");
    expect(fifteen.endDate).toBe("2026-12-12");
    expect(fifteen.days).toBe(15);
    expect(thirty.startDate).toBe("2026-11-13");
    expect(thirty.days).toBe(30);
  });

  test("every day and equipment gets the selected number of columns, including pending measurements", () => {
    const rows = buildTemperatureReportRows({
      units: [unit],
      executions: [],
      freezerItemIds: { "checklist-a": ["freezer-item"] },
      responsibleNames: {},
      period: resolveTemperatureReportPeriod("custom", "2026-12-11", "2026-12-12"),
      measurementsPerDay: 3,
    });
    expect(rows).toHaveLength(4);
    expect(rows[0]?.measurements).toEqual([null, null, null]);
    expect(rows[0]?.status).toContain("Nenhuma medição registrada");
  });

  test("readings follow the configured schedule and show temperature, time and responsible person", () => {
    const answers = {
      "freezer-item": {
        schedules: {
          "14:00": { temps: [-19, -20], off: [false, false], saved_at: "2026-12-12T17:05:00.000Z" },
          "08:00": { temps: [-21, -22], off: [false, false], saved_at: "2026-12-12T11:05:00.000Z" },
        },
      },
    };
    const rows = buildTemperatureReportRows({
      units: [unit],
      executions: [execution(answers)],
      freezerItemIds: { "checklist-a": ["freezer-item"] },
      responsibleNames: { "user-maria": "Maria Silva" },
      period: resolveTemperatureReportPeriod("custom", "2026-12-12", "2026-12-12"),
      measurementsPerDay: 3,
    });
    expect(rows[0]?.measurements[0]?.temperature).toBe(-21);
    expect(rows[0]?.measurements[1]?.temperature).toBe(-19);
    expect(rows[0]?.measurements[2]).toBeNull();
    expect(formatTemperatureMeasurement(rows[0]?.measurements[0] ?? null)).toContain("-21,0 °C");
    expect(formatTemperatureMeasurement(rows[0]?.measurements[0] ?? null)).toContain("Maria Silva");
  });

  test("temperatures above -18 °C are flagged and switched-off equipment is not flagged", () => {
    const answers = {
      "freezer-item": {
        schedules: {
          "08:00": { temps: [-12, null], off: [false, true], saved_at: "2026-12-12T11:05:00.000Z" },
        },
      },
    };
    const rows = buildTemperatureReportRows({
      units: [unit],
      executions: [execution(answers)],
      freezerItemIds: { "checklist-a": ["freezer-item"] },
      responsibleNames: {},
      period: resolveTemperatureReportPeriod("custom", "2026-12-12", "2026-12-12"),
      measurementsPerDay: 1,
    });
    expect(rows[0]?.status).toContain("Fora da faixa ideal");
    expect(rows[1]?.status).toBe("Equipamento desligado em todas as medições");
    expect(formatTemperatureMeasurement(rows[1]?.measurements[0] ?? null)).toContain("Desligado");
  });

  test("the filename identifies the unit and selected period", () => {
    const period = resolveTemperatureReportPeriod("30", "", "", new Date(2026, 11, 12));
    expect(temperatureReportFilename("Loja Centro", period)).toBe("relatorio-temperatura-loja-centro-30dias.pdf");
  });
});
