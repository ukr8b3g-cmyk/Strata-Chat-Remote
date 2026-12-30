"""Standalone Anima preview. No chat session, translation, or network server."""
import os
import secrets
from pathlib import Path
from queue import Queue, Empty
import threading
import time
import tkinter as tk
from tkinter import ttk
from datetime import datetime

from PIL import Image, ImageTk, features
from agent_loop import Control, Cancelled
import art_engine as engine

OUTPUT = Path(__file__).resolve().parent / 'LoRA-Output'
SEED, STRENGTH, QUALITY = 4631, 0.6, 70
FORMATS = {'webp':'WEBP', 'png':'PNG', 'jpg':'JPEG', 'avif':'AVIF'}
EXAMPLE = ('1woman, solo, adult, short dark hair, amber eyes, blue jacket, cowboy shot, sunflower field, '
           'blue sky, clouds. A smiling adult woman in a blue jacket holds a bright sunflower in front of her. '
           'Warm sunlight falls from the right.')
BG, PANEL, TEXT, MUTED, ACCENT = '#14181f', '#222a35', '#f0f4f9', '#aebdd0', '#83e3ca'


GPUUnavailable = engine.GPUUnavailable


def dimensions(w, h):
    try:
        width, height = int(w), int(h)
    except ValueError:
        raise ValueError('WとHには整数を入力してください。') from None
    if min(width, height) <= 0 or width % 16 or height % 16:
        raise ValueError('WとHは16以上の16の倍数で入力してください。')
    return width, height


def has_avif():
    return features.check('avif')


def save_options(fmt, quality):
    if not isinstance(fmt,str) or fmt not in FORMATS or type(quality) is not int or not (0 if fmt=='png' else 1) <= quality <= 100:
        raise ValueError('画像の形式と品質を確認してください。')
    if fmt == 'png':
        return dict(compress_level=round(quality * 9 / 100))
    if fmt == 'webp':
        return dict(quality=quality,lossless=False)
    if fmt == 'avif':
        if not has_avif():
            raise ValueError('この環境ではAVIFを保存できません。別の形式を選んでください。')
        return dict(quality=quality,max_threads=4)
    return dict(quality=quality)


def generate(prompt, width, height, name, control, strength=STRENGTH, seed=SEED, steps=8, cfg=1,
             *, device='gpu', quality=QUALITY, hold=False, format='webp', name2='', strength2=STRENGTH):
    encoding = save_options(format, quality)
    first = engine.lora_settings(dict(lora=name if strength else '', loraStrength=strength))
    second = engine.lora_settings(dict(lora=name2 if strength2 else '', loraStrength=strength2))
    if first and second and name == name2:
        raise ValueError('2つ目には別のLoRAを選んでください。')
    adapter = [first, second] if first and second else first or second
    lite = getattr(control,'lite_job',False) is True
    reuse = (not adapter or (lite and device=='gpu')) and (
        (lite and control.lite_batch) or (device=='gpu' and hold))
    if lite and adapter and reuse:
        import sys
        sys.path.insert(0,str(Path(__file__).resolve().parents[2]))
        from optional.creation.loras import LoRASet
        control.lite_loras=LoRASet(adapter)
    if not reuse:
        engine.release()
    control.check()
    options = {'reuse': True} if reuse else {}
    image = engine.render_image(prompt, seed, device, control, width, height, adapter=adapter,
                                steps=steps, cfg=cfg, **options)
    control.check()
    folder=control.lite_output if lite else OUTPUT
    folder.mkdir(exist_ok=True,parents=True)
    if lite:
        control.saving()
        encoding.update(control.lite_metadata)
    label = 'off'
    if first and second:
        label = f'dual-{strength:g}-{strength2:g}'
    elif adapter:
        label = f"{Path(adapter['lora']).stem[:48]}_{adapter['loraStrength']:g}"
    path = folder / f'{datetime.now():%Y%m%d-%H%M%S-%f}_{label}_{width}x{height}_s{seed}_steps{steps}_cfg{cfg:g}.{format}'
    with path.open('xb') as f:
        try:
            image.save(f, format=FORMATS[format], **encoding)
            f.flush()
            control.check()
        except Exception:
            f.close()
            path.unlink(missing_ok=True)
            raise
    return path, {**first, **{key+'2':value for key,value in second.items()}}


class Preview:
    def __init__(self, root):
        self.root = root
        self.control = self.image = None
        self.results = Queue()
        root.title('Anima  |  LoRA テスト')
        root.configure(bg=BG, padx=16, pady=14)
        root.geometry(f'730x{min(820, root.winfo_screenheight()-90)}')
        root.minsize(570, 470)
        root.option_add('*Font', ('Yu Gothic UI', 10))
        root.protocol('WM_DELETE_WINDOW', self.close)
        row = tk.Frame(root, bg=BG)
        row.pack(fill='x')
        tk.Label(row, text='Anima  /  LoRA テスト', font=('Yu Gothic UI', 14, 'bold'),
                 bg=BG, fg=TEXT).pack(side='left')
        tk.Label(row, text=f'GPU   ·   WebP {QUALITY}',
                 bg=BG, fg=ACCENT).pack(side='right')
        tk.Label(root, text='プロンプト（英語・タグを直接入力）', fg=MUTED, bg=BG).pack(anchor='w', pady=(10, 3))
        field = dict(bg=PANEL, fg=TEXT, insertbackground=ACCENT, relief='flat', highlightthickness=1,
                     highlightbackground='#3c4857', highlightcolor=ACCENT)
        self.prompt = tk.Text(root, height=3, wrap='word', padx=8, pady=6, undo=True, **field)
        self.prompt.pack(fill='x')
        self.prompt.insert('1.0', EXAMPLE)
        row = tk.Frame(root, bg=BG)
        row.pack(fill='x', pady=12)
        self.inputs = []
        for label in ('W', 'H'):
            tk.Label(row, text=label, fg=TEXT, bg=BG).pack(side='left', padx=(0, 5))
            entry = tk.Entry(row, width=6, justify='center', **field)
            entry.insert(0, '512')
            entry.pack(side='left', ipady=5, padx=(0, 12))
            self.inputs.append(entry)
        self.use_lora = tk.BooleanVar(value=False)
        toggle = tk.Checkbutton(row, text='LoRA', variable=self.use_lora, command=self.toggle_lora,
                                bg=BG, fg=TEXT, selectcolor=PANEL, activebackground=BG, activeforeground=ACCENT)
        toggle.pack(side='left', padx=(0, 6))
        self.button = tk.Button(row, text='生成', width=9, relief='flat', bg=ACCENT, fg=BG,
                                activebackground='#acf5df', cursor='hand2', command=self.start)
        self.button.pack(side='right', padx=(12, 0))
        self.select = ttk.Combobox(row, state='readonly', postcommand=self.refresh)
        self.select.pack(side='left', expand=True, fill='x', ipady=4)
        self.select.set('なし')
        self.select.bind('<<ComboboxSelected>>', lambda _: self.use_lora.set(self.select.get() != 'なし'))
        row = tk.Frame(root, bg=BG)
        row.pack(fill='x', pady=(0, 8))
        tk.Label(row, text='LoRA 強度', fg=TEXT, bg=BG).pack(side='left')
        self.strength = tk.DoubleVar(value=STRENGTH)
        slider = tk.Scale(row, from_=0, to=2, resolution=.1, orient='horizontal', variable=self.strength,
                          showvalue=False, bg=BG, troughcolor=PANEL, activebackground=ACCENT,
                          fg=ACCENT, highlightthickness=0, bd=0, sliderlength=18)
        slider.pack(side='left', fill='x', expand=True, padx=8)
        tk.Label(row, textvariable=self.strength, fg=ACCENT, bg=BG, width=4).pack(side='left')
        self.steps, self.cfg = tk.StringVar(value='8'), tk.StringVar(value='1.0')
        self.tuning = [slider, toggle]
        for label, var, limit, step in [('ステップ', self.steps, 100, 1), ('CFG', self.cfg, 30, .1)]:
            tk.Label(row, text=label, bg=BG, fg=TEXT).pack(side='left', padx=(12, 5))
            spin = ttk.Spinbox(row, textvariable=var, from_=step, to=limit, increment=step, width=6)
            spin.pack(side='left', ipady=3)
            self.tuning.append(spin)
        row = tk.Frame(root, bg=BG)
        row.pack(fill='x', pady=(0, 10))
        self.seed = tk.StringVar(value=str(SEED))
        self.random = tk.BooleanVar(value=False)
        tk.Label(row, text='シード', bg=BG, fg=TEXT).pack(side='left')
        for label, value in [('固定', False), ('毎回ランダム', True)]:
            radio = tk.Radiobutton(row, text=label, variable=self.random, value=value, command=self.seed_mode,
                                   bg=BG, fg=TEXT, selectcolor=PANEL, activebackground=BG, activeforeground=ACCENT)
            radio.pack(side='left', padx=4)
            self.tuning.append(radio)
        self.seed_entry = tk.Entry(row, width=12, textvariable=self.seed, readonlybackground=PANEL, **field)
        self.seed_entry.pack(side='left', ipady=4, padx=5)
        reset = tk.Button(row, text='生成設定を初期値に戻す', relief='flat', bg=PANEL, fg=ACCENT, command=self.reset)
        reset.pack(side='right')
        self.tuning.append(reset)
        bottom = tk.Frame(root, bg=BG)
        bottom.pack(side='bottom', fill='x', pady=(9, 0))
        tk.Button(bottom, text='保存先を開く', command=self.open_output, relief='flat', bg=PANEL,
                  fg=ACCENT, cursor='hand2').pack(side='right')
        self.status = tk.Label(bottom, text='生成すると LoRA-Output に保存します。', anchor='w',
                               bg=BG, fg=MUTED, justify='left', wraplength=425)
        self.status.pack(side='left', fill='x', expand=True)
        self.preview = tk.Label(root, text='生成した画像がここに表示されます', bg='#0d1117', fg=MUTED,
                                width=1, height=1)
        self.preview.pack(fill='both', expand=True)
        self.preview.bind('<Configure>', self.display)
        self.refresh()

    def seed_mode(self):
        self.seed_entry.config(state='readonly' if self.random.get() else 'normal')

    def reset(self):
        self.strength.set(STRENGTH)
        self.steps.set('8')
        self.cfg.set('1.0')
        self.random.set(False)
        self.seed.set(str(SEED))
        self.seed_mode()

    def toggle_lora(self):
        if not self.use_lora.get():
            return
        self.refresh()
        values = self.select['values']
        if self.select.get() not in values[1:]:
            if len(values) == 2:
                self.select.current(1)
            else:
                self.use_lora.set(False)
                self.status.config(text='使うLoRAを一覧から選んでください。')

    def refresh(self):
        try:
            self.select['values'] = ['なし', *engine.lora_list()['names']]
        except ValueError as exc:
            self.status.config(text=str(exc))

    def open_output(self):
        try:
            OUTPUT.mkdir(exist_ok=True)
            os.startfile(OUTPUT)
        except OSError:
            self.status.config(text='保存先を開けません。')

    def start(self):
        if self.control:
            return
        prompt = self.prompt.get('1.0', 'end').strip()
        if not prompt:
            self.status.config(text='プロンプトを入力してください。')
            return
        try:
            w, h = dimensions(*(e.get() for e in self.inputs))
        except ValueError as exc:
            self.status.config(text=str(exc))
            return
        name = self.select.get() if self.use_lora.get() else 'なし'
        try:
            steps, cfg = int(self.steps.get()), float(self.cfg.get())
            seed = secrets.randbelow(2**31) if self.random.get() else int(self.seed.get())
            if not (1 <= steps <= 100 and .1 <= cfg <= 30 and 0 <= seed < 2**31):
                raise ValueError
        except ValueError:
            self.status.config(text='ステップは1〜100の整数、CFGは0.1〜30、シードは0〜2147483647の整数にしてください。')
            return
        self.seed.set(str(seed))
        self.control = Control()
        self.started = time.monotonic()
        for field in [self.button, self.prompt, self.select, self.seed_entry, *self.inputs, *self.tuning]:
            field.config(state='disabled')
        self.button.config(text='生成中')
        self.preview.config(image='', text='生成中…')
        self.image = None
        threading.Thread(target=self.worker, args=(prompt, w, h, '' if name == 'なし' else name, self.control,
                                                   self.strength.get(), seed, steps, cfg)).start()
        self.poll()

    def worker(self, *args):
        try:
            self.results.put(generate(*args))
        except Cancelled:
            self.results.put('中止しました。')
        except Exception as exc:
            self.results.put(str(exc))

    def poll(self):
        elapsed = time.monotonic() - self.started
        try:
            result = self.results.get_nowait()
        except Empty:
            self.status.config(text=f'画像を生成中　{elapsed:.0f} 秒')
            self.root.after(120, self.poll)
            return
        self.control = None
        for field in [self.button, self.prompt, *self.inputs, *self.tuning]:
            field.config(state='normal')
        self.seed_mode()
        self.button.config(text='生成')
        self.select.config(state='readonly')
        if isinstance(result, str):
            self.preview.config(text='生成できませんでした')
            self.status.config(text=result)
            return
        path, adapter = result
        with Image.open(path) as im:
            self.image = im.convert('RGB')
        self.display()
        applied = f"　LoRA {adapter['loraApplied']}/{adapter['loraTotal']} 項目" if adapter else ''
        self.status.config(text=f'保存しました　{elapsed:.1f} 秒{applied}\n{path.name}')

    def display(self, event=None):
        if self.image is None:
            return
        im = self.image.copy()
        im.thumbnail((max(1, self.preview.winfo_width()), max(1, self.preview.winfo_height())),
                     Image.Resampling.LANCZOS)
        self.photo = ImageTk.PhotoImage(im)
        self.preview.config(image=self.photo, text='')

    def close(self):
        if self.control:
            self.control.cancel()
        self.root.destroy()


if __name__ == '__main__':
    root = tk.Tk()
    Preview(root)
    root.mainloop()
