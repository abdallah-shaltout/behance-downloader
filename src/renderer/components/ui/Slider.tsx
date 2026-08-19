import * as SliderPrimitive from '@radix-ui/react-slider';

type SliderProps = {
  value: number;
  onValueChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  label: string;
  disabled?: boolean;
};

export function Slider({ value, onValueChange, min, max, step = 1, label, disabled }: SliderProps) {
  return (
    <SliderPrimitive.Root
      className="relative flex h-5 w-full touch-none select-none items-center"
      value={[value]}
      onValueChange={([v]) => onValueChange(v)}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      aria-label={label}
    >
      <SliderPrimitive.Track
        className="relative h-1 grow rounded-full"
        style={{ background: 'var(--ink-500)' }}
      >
        <SliderPrimitive.Range className="absolute h-full rounded-full" style={{ background: 'var(--signal)' }} />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb
        className="block h-4 w-4 rounded-full outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed"
        style={{ background: 'var(--signal)', outlineColor: 'var(--signal)' }}
      />
    </SliderPrimitive.Root>
  );
}
