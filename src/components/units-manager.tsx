import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Profile } from "@/hooks/use-profile";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

type Unit = { id: string; name: string; city: string | null; state: string | null; address: string | null };
type Form = { id?: string; name: string; city: string; state: string; address: string };
const EMPTY: Form = { name: "", city: "", state: "", address: "" };

export function UnitsManager({ profile }: { profile: Profile }) {
  const companyId = profile.company_id;
  const qc = useQueryClient();
  const [form, setForm] = useState<Form | null>(null);
  const [toDelete, setToDelete] = useState<Unit | null>(null);

  const unitsQuery = useQuery({
    queryKey: ["company-units", companyId, "manage"],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase.from("units").select("id,name,city,state,address").eq("company_id", companyId!).order("name");
      if (error) throw error;
      return (data ?? []) as Unit[];
    },
  });

  const refresh = () => {
    qc.invalidateQueries({
      predicate: (q) => q.queryKey.some((k) => typeof k === "string" && k.includes("unit")),
    });
  };

  const save = useMutation({
    mutationFn: async (f: Form) => {
      const name = f.name.trim();
      if (!name) throw new Error("Informe o nome da unidade");
      const payload = {
        name,
        city: f.city.trim() || null,
        state: f.state.trim().toUpperCase() || null,
        address: f.address.trim() || null,
      };
      if (f.id) {
        const { error } = await supabase.from("units").update(payload).eq("id", f.id).eq("company_id", companyId!);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("units").insert({ ...payload, company_id: companyId! } as never);
        if (error) throw error;
      }
    },
    onSuccess: (_d, f) => {
      toast.success(f.id ? "Unidade atualizada" : "Unidade criada");
      setForm(null);
      refresh();
    },
    onError: (e: Error) => toast.error(e.message || "Não foi possível salvar a unidade"),
  });

  const remove = useMutation({
    mutationFn: async (u: Unit) => {
      const { error } = await supabase.from("units").delete().eq("id", u.id).eq("company_id", companyId!);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Unidade excluída"); setToDelete(null); refresh(); },
    onError: () => {
      toast.error("Não foi possível excluir: esta unidade possui registros vinculados (lançamentos, rotinas ou membros).");
      setToDelete(null);
    },
  });

  if (profile.role !== "owner" || !companyId) return null;

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-base font-semibold">Minhas Unidades</div>
        <Button size="sm" onClick={() => setForm(EMPTY)}><Plus size={16} /> Nova Unidade</Button>
      </div>
      {unitsQuery.isPending && <p className="text-sm text-muted-foreground">Carregando...</p>}
      {unitsQuery.isError && <p className="text-sm text-destructive">Erro ao carregar unidades.</p>}
      {unitsQuery.data?.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma unidade cadastrada.</p>}
      <ul className="divide-y">
        {unitsQuery.data?.map((u) => (
          <li key={u.id} className="flex items-center gap-2 py-2">
            <Building2 size={16} className="text-muted-foreground shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium truncate">{u.name}</div>
              {(u.city || u.state) && <div className="text-xs text-muted-foreground truncate">{[u.city, u.state].filter(Boolean).join(" · ")}</div>}
            </div>
            <Button size="icon" variant="ghost" aria-label="Editar unidade"
              onClick={() => setForm({ id: u.id, name: u.name, city: u.city ?? "", state: u.state ?? "", address: u.address ?? "" })}>
              <Pencil size={16} />
            </Button>
            <Button size="icon" variant="ghost" aria-label="Excluir unidade" onClick={() => setToDelete(u)}>
              <Trash2 size={16} className="text-destructive" />
            </Button>
          </li>
        ))}
      </ul>

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{form?.id ? "Editar unidade" : "Nova unidade"}</DialogTitle></DialogHeader>
          {form && (
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(form); }}>
              <div className="space-y-1.5">
                <Label htmlFor="unit-name">Nome *</Label>
                <Input id="unit-name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ex.: Loja Centro" />
              </div>
              <div className="grid grid-cols-[1fr_80px] gap-2">
                <div className="space-y-1.5">
                  <Label htmlFor="unit-city">Cidade</Label>
                  <Input id="unit-city" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="unit-state">UF</Label>
                  <Input id="unit-state" maxLength={2} value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="unit-address">Endereço</Label>
                <Input id="unit-address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
              </div>
              <DialogFooter>
                <Button type="submit" disabled={save.isPending}>{save.isPending ? "Salvando..." : "Salvar"}</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir unidade?</AlertDialogTitle>
            <AlertDialogDescription>Tem certeza que deseja excluir "{toDelete?.name}"? Esta ação não pode ser desfeita.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); if (toDelete) remove.mutate(toDelete); }}>Excluir</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
