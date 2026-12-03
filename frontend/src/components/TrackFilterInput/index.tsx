import * as Ph from "phosphor-react";
import { Input } from "../Input";
import "./styles.css";

interface TrackFilterInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

export function TrackFilterInput({
  value,
  onChange,
  placeholder = "Filtrar músicas...",
}: TrackFilterInputProps) {
  return (
    <Input.Root size="md" className="track-filter-box">
      <Input.Icon icon={Ph.MagnifyingGlass} size={18} />
      <Input.Field
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {value && (
        <Input.Clear
          title="Limpar filtro"
          onClick={() => onChange("")}
        />
      )}
    </Input.Root>
  );
}
