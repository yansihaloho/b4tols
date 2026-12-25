import { Monitor } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { trpc } from "@/providers/trpc";

export function DeviceTargetSelect({
  value,
  onChange,
  label = "Jalankan di PC Target",
  allowAny = true,
  anyLabel = "Otomatis — PC online mana pun yang kosong",
  id,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  label?: string;
  allowAny?: boolean;
  anyLabel?: string;
  id?: string;
}) {
  const { data: devices } = trpc.fbmam.listDevices.useQuery(undefined, { refetchInterval: 15000 });
  const list = (devices ?? []).filter((d) => !d.revoked);
  const online = list.filter((d) => d.online);
  const offline = list.filter((d) => !d.online);

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs text-mist flex items-center gap-1.5">
        <Monitor className="h-3.5 w-3.5 text-cyan-300" /> {label}
      </Label>
      <Select
        value={value ? String(value) : allowAny ? "any" : ""}
        onValueChange={(v) => onChange(v === "any" ? null : Number(v))}
      >
        <SelectTrigger id={id} className="min-h-11 h-11 bg-panelAlt border-input text-xs">
          <SelectValue placeholder="Pilih PC target…" />
        </SelectTrigger>
        <SelectContent className="bg-panelAlt border-hairline text-paper">
          {allowAny && <SelectItem value="any">{anyLabel} ({online.length} online)</SelectItem>}
          {online.map((d) => (
            <SelectItem key={d.id} value={String(d.id)}>
              🟢 PC #{d.id} — {d.name || d.machineName} ({d.activeBrowsers} browser)
            </SelectItem>
          ))}
          {offline.map((d) => (
            <SelectItem key={d.id} value={String(d.id)} className="text-slate-400">
              ⚪ PC #{d.id} — {d.name || d.machineName} (offline — tugas menunggu PC ini)
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
