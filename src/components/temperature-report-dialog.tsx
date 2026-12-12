import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, FileText, Loader2 } from "lucide-react";
import { toast } from "sonner";
import type { Profile } from "@/hooks/use-profile";
import { supabase } from "@/integrations/supabase/client";
import { deliverFile } from "@/lib/file-download";
import {
  buildTemperatureReportRows,
  resolveTemperatureReportPeriod,
  temperatureReportFilename,
  type TemperatureExecution,
  type TemperatureReportPeriodMode,
  type TemperatureReportUnit,
} from "@/lib/temperature-report";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const ALL_UNITS = "all";
const PAGE_SIZE = 1000;

async function fetchExecutions(unitIds: string[], startDate: string, endDate: string): Promise<TemperatureExecution[]> {
  const rows: TemperatureExecution[] = [];
  let from = 0;
  while (true) {
    const { data, error } = await supabase
      .from("checklist_executions")
      .select("id,checklist_id,unit_id,user_id,execution_date,completed_at,created_at,answers_data")
      .in("unit_id", unitIds)
      .gte("execution_date", startDate)
      .lte("execution_date", endDate)
      .order("execution_date", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    const page = (data ?? []) as TemperatureExecution[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
    from += PAGE_SIZE;
  }
}

export function TemperatureReportDialog({ profile }: { profile: Profile }) {
  const companyId = profile.company_id;
  const [open, setOpen] = useState(false);
  const [unitId, setUnitId] = useState(ALL_UNITS);
  const [periodMode, setPeriodMode] = useState<TemperatureReportPeriodMode>("30");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [measurementsPerDay, setMeasurementsPerDay] = useState("3");
  const [generating, setGenerating] = useState(false);
  const [prepared, setPrepared] = useState<{ blob: Blob; filename: string } | null>(null);

  const unitsQuery = useQuery({
    enabled: open && !!companyId && profile.role === "owner",
    queryKey: ["temperature-report-units", companyId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("units")
        .select("id,name,freezer_count,measurement_schedules")
        .eq("company_id", companyId!)
        .order("name");
      if (error) throw error;
      return (data ?? []) as TemperatureReportUnit[];
    },
  });

  useEffect(() => {
    setPrepared(null);
  }, [unitId, periodMode, customStart, customEnd, measurementsPerDay]);

  if (profile.role !== "owner") return null;

  const selectPeriod = (mode: TemperatureReportPeriodMode) => {
    setPeriodMode(mode);
    if (mode === "custom" && (!customStart || !customEnd)) {
      const period = resolveTemperatureReportPeriod("15", "", "");
      setCustomStart(period.startDate);
      setCustomEnd(period.endDate);
    }
  };

  const generate = async () => {
    if (!companyId) {
      toast.error("Sua conta não está vinculada a uma empresa.");
      return;
    }
    const units = unitsQuery.data ?? [];
    const selectedUnits = unitId === ALL_UNITS ? units : units.filter((unit) => unit.id === unitId);
    if (!selectedUnits.length) {
      toast.error("Selecione uma unidade cadastrada.");
      return;
    }
    if (!selectedUnits.some((unit) => (unit.freezer_count ?? 0) > 0)) {
      toast.error("Cadastre a quantidade de freezers da unidade antes de gerar o relatório.");
      return;
    }

    setGenerating(true);
    setPrepared(null);
    try {
      const period = resolveTemperatureReportPeriod(periodMode, customStart, customEnd);
      const dailyTarget = Number(measurementsPerDay);
      const unitLabel = unitId === ALL_UNITS ? "Todas as Unidades" : selectedUnits[0]?.name ?? "Unidade";
      const unitIds = selectedUnits.map((unit) => unit.id);

      const [companyResult, checklistsResult, executions] = await Promise.all([
        supabase.from("companies").select("name").eq("id", companyId).maybeSingle(),
        supabase.from("checklists").select("id,checklist_items(id,response_type)").eq("company_id", companyId),
        fetchExecutions(unitIds, period.startDate, period.endDate),
      ]);
      if (companyResult.error) throw companyResult.error;
      if (checklistsResult.error) throw checklistsResult.error;

      const freezerItemIds: Record<string, string[]> = {};
      for (const checklist of checklistsResult.data ?? []) {
        freezerItemIds[checklist.id] = ((checklist as any).checklist_items ?? [])
          .filter((item: any) => item.response_type === "freezer_temperatures")
          .map((item: any) => String(item.id));
      }

      const userIds = Array.from(new Set(executions.map((execution) => execution.user_id).filter(Boolean))) as string[];
      const responsibleNames: Record<string, string> = {};
      if (userIds.length) {
        const { data: users, error: usersError } = await supabase
          .from("profiles")
          .select("user_id,name,email")
          .in("user_id", userIds);
        if (usersError) throw usersError;
        for (const user of users ?? []) {
          if (user.user_id) responsibleNames[user.user_id] = user.name || user.email || "Responsável não identificado";
        }
      }

      const rows = buildTemperatureReportRows({
        units: selectedUnits,
        executions,
        freezerItemIds,
        responsibleNames,
        period,
        measurementsPerDay: dailyTarget,
      });
      const { createTemperatureReportPdf } = await import("@/lib/temperature-report-pdf");
      const blob = createTemperatureReportPdf({
        companyName: companyResult.data?.name ?? "Organização",
        unitLabel,
        period,
        measurementsPerDay: dailyTarget,
        generatedAt: new Date(),
        rows,
      });
      const filename = temperatureReportFilename(unitLabel, period);
      setPrepared({ blob, filename });
      toast.success("PDF gerado. Toque em Baixar PDF para salvar.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível gerar o relatório.");
    } finally {
      setGenerating(false);
    }
  };

  const download = () => {
    if (!prepared) return;
    void deliverFile(prepared.blob, prepared.filename).catch(() => {
      toast.error("Não foi possível baixar o PDF. Tente novamente.");
    });
  };

  return (
    <>
      <Button type="button" variant="outline" className="w-full gap-2" onClick={() => setOpen(true)}>
        <FileText size={17} /> Relatório de Temperatura
      </Button>
      <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen);
          if (!nextOpen) setPrepared(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Relatório de Controle de Temperatura</DialogTitle>
            <DialogDescription>
              Documento para auditoria e Vigilância Sanitária, com medições, responsáveis e pendências.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="temperature-report-unit">Unidade</Label>
              <Select value={unitId} onValueChange={setUnitId} disabled={unitsQuery.isPending || unitsQuery.isError}>
                <SelectTrigger id="temperature-report-unit">
                  <SelectValue placeholder={unitsQuery.isPending ? "Carregando unidades..." : "Selecione a unidade"} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_UNITS}>Todas as Unidades</SelectItem>
                  {(unitsQuery.data ?? []).map((unit) => (
                    <SelectItem key={unit.id} value={unit.id}>{unit.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {unitsQuery.isError && <p className="text-sm text-destructive">Não foi possível carregar as unidades.</p>}
              {!unitsQuery.isPending && !unitsQuery.isError && unitsQuery.data?.length === 0 && (
                <p className="text-sm text-muted-foreground">Nenhuma unidade cadastrada.</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Período</Label>
              <div className="grid grid-cols-3 gap-2">
                <Button type="button" variant={periodMode === "15" ? "default" : "outline"} aria-pressed={periodMode === "15"} onClick={() => selectPeriod("15")}>
                  15 dias
                </Button>
                <Button type="button" variant={periodMode === "30" ? "default" : "outline"} aria-pressed={periodMode === "30"} onClick={() => selectPeriod("30")}>
                  30 dias
                </Button>
                <Button type="button" variant={periodMode === "custom" ? "default" : "outline"} aria-pressed={periodMode === "custom"} onClick={() => selectPeriod("custom")}>
                  Personalizado
                </Button>
              </div>
              {periodMode === "custom" && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="space-y-1.5">
                    <Label htmlFor="temperature-report-start">Data inicial</Label>
                    <Input id="temperature-report-start" type="date" value={customStart} max={customEnd || undefined} onChange={(event) => setCustomStart(event.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="temperature-report-end">Data final</Label>
                    <Input id="temperature-report-end" type="date" value={customEnd} min={customStart || undefined} onChange={(event) => setCustomEnd(event.target.value)} />
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="temperature-report-frequency">Frequência de medições por dia</Label>
              <Select value={measurementsPerDay} onValueChange={setMeasurementsPerDay}>
                <SelectTrigger id="temperature-report-frequency"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {[1, 2, 3, 4].map((amount) => (
                    <SelectItem key={amount} value={String(amount)}>
                      {amount} mediç{amount === 1 ? "ão" : "ões"} por dia{amount === 3 ? " — Manhã, Tarde e Noite" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <p className="text-xs text-muted-foreground">
              O PDF inclui todos os dias e equipamentos do período, mesmo quando uma medição estiver pendente.
            </p>

            {prepared && (
              <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
                <div className="text-sm font-medium">Seu PDF está pronto.</div>
                <div className="text-xs text-muted-foreground break-all">{prepared.filename}</div>
                <Button type="button" className="w-full" onClick={download}>
                  <Download size={17} /> Baixar PDF
                </Button>
                <p className="text-[11px] text-muted-foreground">No iPhone, use a opção “Salvar em Arquivos” no menu de compartilhamento.</p>
              </div>
            )}
          </div>

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={generating}>Fechar</Button>
            <Button type="button" onClick={generate} disabled={generating || unitsQuery.isPending || unitsQuery.isError}>
              {generating ? <Loader2 className="animate-spin" size={17} /> : <FileText size={17} />}
              {generating ? "Gerando PDF..." : prepared ? "Gerar novamente" : "Gerar PDF"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
