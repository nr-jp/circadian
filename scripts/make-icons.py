"""Draws the app icons into public/. Run once after changing the mark: python3 scripts/make-icons.py"""
import math
import pathlib
import cairo  # pip install pycairo (or cairocffi as cairo)

OUT = pathlib.Path(__file__).resolve().parent.parent / "public"
GROUND = (0x0E / 255, 0x0E / 255, 0x12 / 255)
GREEN = (0x00 / 255, 0xC9 / 255, 0x8A / 255)
AMBER = (0xFF / 255, 0xB3 / 255, 0x00 / 255)


def mark(ctx, size, scale):
    """The arc and dot on a 120 unit grid, centred, at `scale` of the canvas."""
    unit = size * scale / 120
    ctx.save()
    ctx.translate(size / 2 - 60 * unit, size / 2 - 60 * unit)
    ctx.scale(unit, unit)
    gradient = cairo.LinearGradient(20, 105, 100, 15)
    gradient.add_color_stop_rgb(0.15, *GREEN)
    gradient.add_color_stop_rgb(1, *AMBER)
    ctx.set_source(gradient)
    ctx.set_line_width(16)
    ctx.set_line_cap(cairo.LINE_CAP_ROUND)
    ctx.arc(60, 60, 42, math.radians(10), math.radians(290))
    ctx.stroke()
    ctx.set_source_rgb(*AMBER)
    ctx.arc(96.4, 39, 10.5, 0, 2 * math.pi)
    ctx.fill()
    ctx.restore()


def icon(name, size, scale, radius):
    surface = cairo.ImageSurface(cairo.FORMAT_ARGB32, size, size)
    ctx = cairo.Context(surface)
    r = size * radius
    ctx.new_sub_path()
    for cx, cy, a in ((size - r, r, -90), (size - r, size - r, 0), (r, size - r, 90), (r, r, 180)):
        ctx.arc(cx, cy, r, math.radians(a), math.radians(a + 90))
    ctx.close_path()
    ctx.set_source_rgb(*GROUND)
    ctx.fill()
    mark(ctx, size, scale)
    surface.write_to_png(str(OUT / name))


icon("icon-192.png", 192, 0.68, 0.22)
icon("icon-512.png", 512, 0.68, 0.22)
icon("icon-maskable-512.png", 512, 0.52, 0)  # full bleed, mark inside the safe zone
icon("apple-touch-icon.png", 180, 0.68, 0)  # iOS rounds the corners itself
