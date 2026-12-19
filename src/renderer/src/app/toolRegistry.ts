import { AudioLines, Boxes, Calculator, Contrast, CupSoda, Flower, Hexagon, Layers, LayoutGrid, LocateFixed, NotebookPen, Presentation, Puzzle, Ruler, Scissors, Sparkles, SprayCan, SquaresSubtract, Stamp, Tags } from 'lucide-react'
import { CrateMakerTool } from '../tools/crate-maker/CrateMakerTool'
import { CutOutlineTool } from '../tools/cut-outline/CutOutlineTool'
import { GeneratedArtTool } from '../tools/generated-art/GeneratedArtTool'
import { InlayMakerTool } from '../tools/inlay-maker/InlayMakerTool'
import { JigLayoutTool } from '../tools/jig-layout/JigLayoutTool'
import { KerfGaugeTool } from '../tools/kerf-gauge/KerfGaugeTool'
import { LayeredArtTool } from '../tools/layered-art/LayeredArtTool'
import { MonogramMakerTool } from '../tools/monogram-maker/MonogramMakerTool'
import { PatternMakerTool } from '../tools/pattern-maker/PatternMakerTool'
import { PhotoPlacementTool } from '../tools/photo-placement/PhotoPlacementTool'
import { PhotoPrepTool } from '../tools/photo-prep/PhotoPrepTool'
import { PuzzleMakerTool } from '../tools/puzzle-maker/PuzzleMakerTool'
import { QuoteAppSettings } from '../tools/quote-calculator/AppSettings'
import { QuoteCalculatorTool } from '../tools/quote-calculator/QuoteCalculatorTool'
import { SettingsLogTool } from '../tools/settings-log/SettingsLogTool'
import { SoundWaveTool } from '../tools/sound-wave/SoundWaveTool'
import { StandMakerTool } from '../tools/stand-maker/StandMakerTool'
import { StarMapTool } from '../tools/star-map/StarMapTool'
import { StencilMakerTool } from '../tools/stencil-maker/StencilMakerTool'
import { TagMakerTool } from '../tools/tag-maker/TagMakerTool'
import { TumblerAppSettings } from '../tools/tapered-tumbler/AppSettings'
import { tumblerProject } from '../tools/tapered-tumbler/project'
import { TaperedTumblerTool } from '../tools/tapered-tumbler/TaperedTumblerTool'
import type { ToolDefinition } from './tool'

export type { ToolDefinition } from './tool'

/**
 * Every tool in the app. To add one, create a folder under tools/ and add an
 * entry here; the sidebar, the File menu and the Settings window pick it up.
 */
export const TOOLS: ToolDefinition[] = [
  {
    id: 'tapered-tumbler',
    name: 'Tapered tumbler',
    short: 'Tumbler',
    description: 'Correct artwork for engraving on tapered tumblers with a rotary.',
    icon: CupSoda,
    component: TaperedTumblerTool,
    project: tumblerProject,
    settings: TumblerAppSettings
  },
  {
    id: 'photo-prep',
    name: 'Photo prep',
    short: 'Photo',
    description: 'Crop a photo, set its tone and turn it into dots, or into line art of dots, lines or a spiral, for the tumbler or for flat work.',
    icon: Contrast,
    component: PhotoPrepTool
  },
  {
    id: 'pattern-maker',
    name: 'Pattern maker',
    short: 'Pattern',
    description: 'Honeycomb, scales, waves and other patterns that go right round a tumbler without a visible seam.',
    icon: Hexagon,
    component: PatternMakerTool
  },
  {
    id: 'generated-art',
    name: 'Generated art',
    short: 'Art',
    description: 'Mandalas, spirograph curves, mazes and Celtic knots from a few settings, as single pieces to engrave, score or cut.',
    icon: Flower,
    component: GeneratedArtTool
  },
  {
    id: 'cut-outline',
    name: 'Cut outline',
    short: 'Outline',
    description: 'A cut line a set distance around any artwork, with a hole or tab to hang it from.',
    icon: Scissors,
    component: CutOutlineTool
  },
  {
    id: 'inlay-maker',
    name: 'Inlay maker',
    short: 'Inlay',
    description: 'A pocket in the base and a plug for every colour of a design, each drawn for its kerf so they press together.',
    icon: SquaresSubtract,
    component: InlayMakerTool
  },
  {
    id: 'layered-art',
    name: 'Layered art',
    short: 'Layers',
    description: 'A design split into sheets, one a colour, that are cut and stacked, with a shared frame or alignment holes and a 3D view of the stack.',
    icon: Layers,
    component: LayeredArtTool
  },
  {
    id: 'stencil-maker',
    name: 'Stencil bridges',
    short: 'Stencil',
    description: 'A stencil of lettering or artwork, with bridges that keep the middles of letters from falling out.',
    icon: SprayCan,
    component: StencilMakerTool
  },
  {
    id: 'monogram-maker',
    name: 'Monogram maker',
    short: 'Monogram',
    description: 'Initials shaped into a circle, interlocking letters, or a large letter split by a name, with a ring or wreath around.',
    icon: Stamp,
    component: MonogramMakerTool
  },
  {
    id: 'tag-maker',
    name: 'Signs, tags and patches',
    short: 'Tags',
    description: 'Shapes with text, a border and holes, made one at a time or in bulk from a list, laid out on a sheet.',
    icon: Tags,
    component: TagMakerTool
  },
  {
    id: 'stand-maker',
    name: 'Slot and stand maker',
    short: 'Stand',
    description: 'A slotted base, feet or an easel for a sign, with slots drawn for the thickness and kerf of the material.',
    icon: Presentation,
    component: StandMakerTool
  },
  {
    id: 'crate-maker',
    name: 'Crate maker',
    short: 'Crate',
    description: 'A stackable crate with finger joints, hand holes and slats if you like, its parts laid out on sheets to cut.',
    icon: Boxes,
    component: CrateMakerTool
  },
  {
    id: 'puzzle-maker',
    name: 'Puzzle maker',
    short: 'Puzzle',
    description: 'Jigsaw cut lines over a picture, for a size and a number of pieces, with a frame or tray as a second file.',
    icon: Puzzle,
    component: PuzzleMakerTool
  },
  {
    id: 'sound-wave',
    name: 'Sound wave art',
    short: 'Wave',
    description: 'A recording as a waveform to engrave or cut: bars, an outline or a ring, with a line of text and a QR code that plays it.',
    icon: AudioLines,
    component: SoundWaveTool
  },
  {
    id: 'star-map',
    name: 'Star map',
    short: 'Stars',
    description: 'The night sky over a place at a date and time, as a round chart with constellation lines and lines of text, to engrave.',
    icon: Sparkles,
    component: StarMapTool
  },
  {
    id: 'photo-placement',
    name: 'Photo placement',
    short: 'Place',
    description: 'Place artwork on an item of any shape from a phone photo of it, straightened and set to true size by a marker.',
    icon: LocateFixed,
    component: PhotoPlacementTool
  },
  {
    id: 'jig-layout',
    name: 'Jig layout',
    short: 'Jig',
    description: 'A jig with a pocket for each flat item, and a template that marks where the artwork goes.',
    icon: LayoutGrid,
    component: JigLayoutTool
  },
  {
    id: 'kerf-gauge',
    name: 'Kerf test and fit gauge',
    short: 'Kerf',
    description: 'Measure how much the laser burns away in a material, and save it for tools that cut joints.',
    icon: Ruler,
    component: KerfGaugeTool
  },
  {
    id: 'settings-log',
    name: 'Settings log',
    short: 'Log',
    description: 'A notebook of laser settings you have tried, on what, and how they came out.',
    icon: NotebookPen,
    component: SettingsLogTool
  },
  {
    id: 'quote-calculator',
    name: 'Quote calculator',
    short: 'Quote',
    description: 'What to ask for a job: material, machine time, your own time, markup and tax, for one item and for the batch.',
    icon: Calculator,
    component: QuoteCalculatorTool,
    settings: QuoteAppSettings
  }
]
