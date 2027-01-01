interface SwitchControlProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
}

export function SwitchControl({ checked, onChange, label, disabled = false }: SwitchControlProps) {
  return (
    <label className="relative isolate inline-flex items-center justify-between gap-3 select-none min-h-[44px]">
      <span className="text-sm font-medium">{label}</span>
      <input
        type="checkbox"
        role="switch"
        className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="ui-switch" aria-hidden="true" />
    </label>
  );
}
