interface SwitchControlProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
}

export function SwitchControl({ checked, onChange, label, disabled = false }: SwitchControlProps) {
  return (
    <label className="inline-flex items-center justify-between gap-3 cursor-pointer select-none min-h-[44px]">
      <span className="text-sm font-medium">{label}</span>
      <input
        type="checkbox"
        className="ui-switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        {...({ switch: '' } as Record<string, unknown>)}
      />
    </label>
  );
}
