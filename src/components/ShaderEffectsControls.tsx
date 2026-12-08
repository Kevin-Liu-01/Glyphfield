'use client';

import { T } from 'gt-next';
import { useState } from 'react';
import { useCachedGT } from '@/hooks/useCachedGT';
import { useMountEffect } from '@/hooks/useMountEffect';
import { normalizeHex } from '@/lib/color';
import DesignLabRangeControl from './DesignLabRangeControl';
import ColorControl from './ui/ColorControl';
import StudioRange from './ui/StudioRange';
import StudioSelect from './ui/StudioSelect';
import StudioCheckbox from './ui/StudioCheckbox';
import { getShaderEffect, loadedShaderEffectsProps, loadShaderEffectsProps, type ShaderEffectControl, type ShaderEffectProps, type ShaderEffectsPropsModule, type ShaderEffectValue } from '@/lib/shaderEffects';
import type { ShaderEffectPalette } from '@/lib/shaderEffectsProps';

type EffectValueHandler = (value: ShaderEffectValue) => void;

function parseStructuredValue(value: string): ShaderEffectValue {
  try { return JSON.parse(value); } catch { return value; }
}

/** A nested control edits one field. This turns the owner's handler into the field's, or into none. */
function fieldHandler(handler: EffectValueHandler | undefined, toOwnerValue: (field: ShaderEffectValue) => ShaderEffectValue): EffectValueHandler | undefined {
  return handler ? (field) => handler(toOwnerValue(field)) : undefined;
}

/** Read a local image once, scaling anything over 2048 px here rather than in every renderer. */
async function readSourceImage(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));
  if (scale < 1) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas.toDataURL(file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.92);
  }
  bitmap.close();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the image.'));
    reader.readAsDataURL(file);
  });
}

function useShaderEffectsProps(): ShaderEffectsPropsModule | undefined {
  const [loaded, setLoaded] = useState(loadedShaderEffectsProps);
  useMountEffect(() => {
    if (loaded) return;
    let live = true;
    void loadShaderEffectsProps().then((module) => { if (live) setLoaded(module); }, () => {});
    return () => { live = false; };
  });
  return loaded;
}

function StructuredControl({ label, value, onChange }: { label: string; value: ShaderEffectValue; onChange: (value: ShaderEffectValue) => void }) {
  const gt = useCachedGT();
  const [error, setError] = useState('');
  return <label className='flex flex-col gap-2 text-xs'>{label}
    <textarea key={JSON.stringify(value)} aria-label={label} className='min-h-20 rounded border border-border bg-background p-2 font-mono text-xs' defaultValue={JSON.stringify(value, null, 2)} onBlur={(event) => {
      try { onChange(JSON.parse(event.target.value)); setError(''); } catch (cause) { setError(cause instanceof Error ? cause.message : gt('Invalid value')); }
    }} />
    {error ? <span role='alert'>{error}</span> : null}
  </label>;
}
function ListControl({ label, value, gradient, onChange, onPreview }: { label: string; value: ShaderEffectValue; gradient: boolean; onChange: EffectValueHandler; onPreview?: EffectValueHandler }) {
  const gt = useCachedGT();
  const items = Array.isArray(value) ? value : [];
  return <div className='flex flex-col gap-3 text-xs'><p>{label}</p>
    {items.map((item, index) => item && typeof item === 'object' && !Array.isArray(item) ? <fieldset key={index} className='flex flex-col gap-3 rounded border border-border p-3'><legend>{label} {index + 1}</legend>
      {Object.entries(item).map(([key, field]) => <NativeControl key={key} name={key} control={{ label: `${label} ${index + 1} ${key}`, type: key === 'color' ? 'color' : key === 'position' && typeof field === 'object' ? 'position' : undefined, ...(gradient && key === 'position' ? { min: 0, max: 1, step: 0.01 } : {}) }} value={field} onChange={(next) => onChange(items.map((entry, itemIndex) => itemIndex === index ? { ...item, [key]: next } : entry))} onPreview={fieldHandler(onPreview, (next) => items.map((entry, itemIndex) => itemIndex === index ? { ...item, [key]: next } : entry))} />)}
      {items.length > 1 ? <button type='button' className='text-left underline' onClick={() => onChange(items.filter((_, itemIndex) => itemIndex !== index))}>{gt('Remove {item}', { item: index + 1 })}</button> : null}
    </fieldset> : null)}
    {items.length < 8 ? <button type='button' className='text-left underline' onClick={() => onChange([...items, gradient ? { color: '#FFFFFF', position: 1 } : structuredClone(items[0] ?? { position: { x: 0.5, y: 0.5 }, color: '#FFFFFF', intensity: 2 })])}>{gradient ? gt('Add color stop') : gt('Add light')}</button> : null}
    {gradient && items.length ? <button type='button' className='text-left underline' onClick={() => onChange(null)}><T>Use Color A and Color B</T></button> : null}
  </div>;
}

function NativeColorControl({ label, value, onChange, onPreview }: { label: string; value: ShaderEffectValue; onChange: EffectValueHandler; onPreview?: EffectValueHandler }) {
    const gt = useCachedGT();
    const hex = String(value);
    const opacity = hex.length === 9 ? parseInt(hex.slice(7), 16) / 255 * 100 : 100;
    const color = hex.length === 9 ? hex.slice(0, 7) : normalizeHex(hex);
    const combine = (nextColor: string, alpha: number) => alpha >= 100 ? nextColor : `${nextColor}${Math.round(alpha / 100 * 255).toString(16).padStart(2, '0')}`;
    // Without a preview handler ColorControl reports a drag through onChange, as before.
    const previewColor = onPreview ? (next: string) => onPreview(combine(next, opacity)) : undefined;
    const previewOpacity = onPreview ? (alpha: number) => onPreview(combine(color, alpha)) : undefined;
    return <ColorControl ariaLabel={gt('Effect {label}', { label })} label={label} value={color} opacity={opacity} onOpacityChange={(alpha) => onChange(combine(color, alpha))} onOpacityPreview={previewOpacity} onChange={(next) => onChange(combine(next, opacity))} onPreview={previewColor} />;
}

/**
 * A numeric setting. With a preview handler the drag previews and the release
 * commits once, like every other Design Lab range; without one each input
 * event commits, as the other tools expect.
 */
function EffectNumberControl({ ariaLabel, control, label, value, onChange, onPreview }: { ariaLabel: string; control: ShaderEffectControl; label: string; value: number; onChange: EffectValueHandler; onPreview?: EffectValueHandler }) {
  const min = control.min ?? 0;
  const max = control.max ?? Math.max(100, value * 2);
  const step = control.step ?? 0.01;
  if (onPreview) return <DesignLabRangeControl ariaLabel={ariaLabel} formatValue={(next) => String(Number(next.toFixed(3)))} label={label} max={max} min={min} onChange={onChange} onPreview={onPreview} step={step} value={value} />;
  return <label className='flex flex-col gap-2 text-xs'><span className='flex justify-between gap-2'>{label}<output>{Number(value.toFixed(3))}</output></span><StudioRange aria-label={ariaLabel} min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} /></label>;
}

function NativeControl({ name, control, value, onChange, onPreview }: { name: string; control: ShaderEffectControl; value: ShaderEffectValue; onChange: EffectValueHandler; onPreview?: EffectValueHandler }) {
  const gt = useCachedGT();
  const types = [control.type].flat();
  // Upstream labels are catalog data, like material names; only the wrapper text is translated.
  const label = control.label ?? name;
  const ariaLabel = gt('Effect {label}', { label });
  if (types.some((type) => type === 'gradient-stops' || type === 'list')) return <ListControl label={label} value={value} gradient={types.includes('gradient-stops')} onChange={onChange} onPreview={onPreview} />;
  if (types.includes('local-image')) return <label className='flex flex-col gap-2 text-xs'>{label}<input type='file' aria-label={gt('Effect source image')} accept='image/png,image/jpeg,image/webp' onChange={(event) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > 12_000_000) { event.target.setCustomValidity(gt('Choose an image under 12 MB.')); event.target.reportValidity(); return; }
    event.target.setCustomValidity('');
    void readSourceImage(file).then(onChange).catch((cause: unknown) => { input.setCustomValidity(cause instanceof Error ? cause.message : gt('Could not import image.')); input.reportValidity(); });
  }} />{value ? <button type='button' className='text-left underline' onClick={() => onChange('')}><T>Use the sample image</T></button> : null}</label>;
  if (types.includes('color')) return <NativeColorControl label={label} value={value} onChange={onChange} onPreview={onPreview} />;
  if (control.options?.length) return <label className='flex flex-col gap-2 text-xs'>{label}<StudioSelect ariaLabel={ariaLabel} value={String(value)} options={control.options.map((option) => ({ label: option.label, value: String(option.value) }))} onValueChange={(next) => onChange(control.options!.find((option) => String(option.value) === next)!.value)} /></label>;
  if (typeof value === 'boolean') return <label className='flex items-center justify-between gap-3 text-xs'>{label}<StudioCheckbox aria-label={ariaLabel} checked={value} onChange={(event) => onChange(event.target.checked)} /></label>;
  if (typeof value === 'number') return <EffectNumberControl ariaLabel={ariaLabel} control={control} label={label} value={value} onChange={onChange} onPreview={onPreview} />;
  if (types.includes('position') && value && !Array.isArray(value) && typeof value === 'object') return <div className='flex flex-col gap-3'>{['x', 'y'].map((axis) => <NativeControl key={axis} name={`${name} ${axis}`} control={{ label: `${label} ${axis.toUpperCase()}`, min: -1, max: 2, step: 0.01 }} value={value[axis]} onChange={(next) => onChange({ ...value, [axis]: next })} onPreview={fieldHandler(onPreview, (next) => ({ ...value, [axis]: next }))} />)}</div>;
  if (typeof value === 'string' && !types.some((type) => type === 'shape' || type === 'shape3d')) return <label className='flex flex-col gap-2 text-xs'>{label}<input aria-label={ariaLabel} className='min-w-0 rounded border border-border bg-background p-2' value={value} onChange={(event) => onChange(event.target.value)} /></label>;
  if (typeof value === 'string') return <StructuredControl label={ariaLabel} value={parseStructuredValue(value)} onChange={(next) => onChange(JSON.stringify(next))} />;
  return <StructuredControl label={ariaLabel} value={value} onChange={onChange} />;
}

/**
 * `value` holds only explicit edits; everything else shows its default or palette-seeded value.
 * `layerSource` is for Design Lab Effect layers, whose source is the layers beneath, so no image upload is offered.
 * `onPreview` receives the settings while a slider or colour is being dragged; `onChange` then commits once on release.
 */
export default function ShaderEffectsControls({ layerSource = false, materialId, palette, value, onChange, onPreview }: { layerSource?: boolean; materialId: string; palette: ShaderEffectPalette; value?: ShaderEffectProps; onChange: (value: ShaderEffectProps) => void; onPreview?: (value: ShaderEffectProps) => void }) {
  const gt = useCachedGT();
  const effect = getShaderEffect(materialId);
  const loaded = useShaderEffectsProps();
  if (!effect) return null;
  if (!loaded) return <p className='text-xs leading-5 text-muted-foreground' role='status'><T>Loading effect settings…</T></p>;
  const explicit = value ?? {};
  const withField = (name: string, next: ShaderEffectValue) => loaded.validateShaderEffectProps(materialId, { ...explicit, [name]: next });
  const props = loaded.resolveShaderEffectProps(materialId, { ...palette, effectProps: explicit });
  const controls = loaded.visibleShaderEffectControls(materialId, props)
    .filter(([, control]) => !layerSource || ![control.type].flat().includes('local-image'));
  const groups = [...new Set(controls.map(([, control]) => control.group ?? 'Effect'))];
  return <div className='flex flex-col gap-4'>
    <p className='text-xs leading-5 text-muted-foreground'>
      {gt('Shaders.com · {category} · WebGPU', { category: effect.category })}
      {layerSource ? ` ${gt('Applies to the layers beneath this effect.')}` : effect.requiresChild ? ` ${gt('Applies to your image, or to a sample mapped onto the shader colors when no image is attached.')}` : ''}
    </p>
    {groups.map((group) => <details open key={group} className='border-t border-border pt-3'><summary className='cursor-pointer text-xs font-medium'>{group}</summary><div className='flex flex-col gap-4 pt-4'>
      {controls.filter(([, control]) => (control.group ?? 'Effect') === group).map(([name, control]) => <NativeControl key={name} name={name} control={control} value={props[name]} onChange={(next) => onChange(withField(name, next))} onPreview={onPreview ? (next) => onPreview(withField(name, next)) : undefined} />)}
    </div></details>)}
    <button className='text-left text-xs underline underline-offset-4' type='button' onClick={() => onChange({})}><T>Reset effect settings</T></button>
  </div>;
}
