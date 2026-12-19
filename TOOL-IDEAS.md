# Tool ideas

Twenty tools the app does not have yet. None repeats a tool that is already in it (the 25 ideas from the first list are all built). Each says what it makes, why it is worth having, what in the app it can build on, and roughly how much work it is: **S** a few days, **M** about a week, **L** more.

If I had to pick three to do first: **Dividers** (a crate or box is far more useful with them, and they reuse the crate's slots), **Box and drawer maker** (reuses the crate's finger joints for the most common laser project there is) and **Image trace** (customers send JPG logos every day).

## Boxes and things that are built

### 1. Box and drawer maker
Closed boxes with a lift-off, sliding or hinged lid, and drawers sized to slide into a carcass with the play you ask for. Lanterns too: a box with patterned panels and a tea-light holder.
- **Why**: boxes are the most common laser-cut project; the crate maker only makes open crates.
- **Builds on**: the crate maker's finger joints, kerf and fit; the pattern maker for lantern panels. **M**

### 2. Dividers and organiser inserts
Slotted dividers that cross each other (an egg-crate grid) sized to the inside of a crate, box or drawer, with compartments of the widths you choose.
- **Why**: turns crates and boxes into tool, craft or jewellery organisers.
- **Builds on**: the crate maker's inside size, the stand maker's slots drawn for the kerf. **S**

### 3. Living hinge maker
Cut patterns that let plywood or MDF bend, worked out for the radius and angle you need, with the length of the flexing part calculated for you.
- **Why**: curved boxes, book covers and round-cornered boxes; getting the pattern right by trial wastes material.
- **Builds on**: the kerf tool's materials; a hinge option for the box maker. **M**

### 4. Picture frame maker
A frame built from stacked sheets with a rebate for the glass, photo and back, sized to the photo, with a hanger slot or a stand at the back.
- **Why**: a common product, and frames are fiddly to draw by hand.
- **Builds on**: layered art (stacked sheets and its 3D view), the stand maker. **S**

### 5. Gear maker
Gears with true involute teeth that mesh, racks, and centre holes for dowels or bearings, drawn for the kerf.
- **Why**: wooden clocks, toys and kinetic pieces; gears drawn by eye bind or rattle.
- **Builds on**: the kerf tool; curve fitting from the shape code. **M**

### 6. Slice form
A 3D shape (from an STL file, or a sphere, heart or animal outline) cut into flat slices that slot together crosswise into a solid-looking model.
- **Why**: striking display pieces and lamps from cheap sheet material.
- **Builds on**: the stand maker's half-lap slots; sheet packing from the crate maker. Needs an STL reader. **L**

### 7. Big sign splitter
A design larger than the laser bed split into pieces that join with jigsaw-shaped or dovetail joints, laid out one file a piece, with alignment marks for engraving across the joins.
- **Why**: the S1 bed is 498 × 319 mm; signs and wall art are often bigger.
- **Builds on**: the puzzle maker's knob shapes, the jig layout's bed presets. **M**

### 8. Packaging dielines
Tuck-end boxes, pillow boxes and gift boxes for card stock, with red cut lines and blue score lines to fold, sized to the product they hold.
- **Why**: sellers need packaging for what they make, and the S1 cuts card well.
- **Builds on**: the score and cut colours every tool already uses. **M**

### 9. Leather patterns
Card holders, wallets, key fobs and coasters for leather, with stitching holes spaced evenly along every seam so that the two sides line up.
- **Why**: leather engraves and cuts well on a diode laser, and evenly spaced holes are the hard part by hand.
- **Builds on**: the cut outline code for offsets. **M**

## Products and gifts

### 10. Cake topper maker
A name or a phrase in a script font, the letters joined into one piece with a bar under them and stakes to push into a cake, with a check for parts too thin to survive.
- **Why**: a common laser product, and joining script letters by hand is slow.
- **Builds on**: text as outlines, growing and joining shapes, the artwork check's thin-part test. **M**

### 11. Name puzzle
A child's name as chunky letter pieces that drop into a board, with a tray underneath and finger holes.
- **Why**: a popular gift that the jigsaw puzzle maker does not cover.
- **Builds on**: text as outlines, the inlay maker's pocket-and-plug fit. **S**

### 12. Clock face maker
Hour and minute marks, numerals (Arabic or Roman), a centre hole sized for common quartz movements, on a round or any other outline.
- **Why**: a good gift, and the marks have to be spaced exactly.
- **Builds on**: the generated art's radial layouts, text on an arc from the monogram maker. **S**

### 13. Street map
The streets of a place from OpenStreetMap, drawn thicker for main roads, cut to a circle, heart or any outline, for coasters, frames and tumblers.
- **Why**: city and "where we met" maps are popular gifts.
- **Builds on**: the star map's places list; the tumbler tool for wraps. Needs the internet to fetch map data, and every file must credit "© OpenStreetMap contributors" (ODbL). **L**

### 14. Topographic map
The landscape of a place as contour layers to cut and stack, with the 3D view showing the result before cutting.
- **Why**: stacked topo maps of a home town, a mountain or a lake are a strong gift.
- **Builds on**: layered art (layers, alignment holes, 3D stack). Needs open elevation data (such as SRTM) fetched over the internet. **L**

### 15. Cross-slot ornaments
A shape cut twice, each with a half slot, that slot together at right angles into a 3D tree, star or bauble that stands on its own.
- **Why**: quick seasonal products from offcuts.
- **Builds on**: the stand maker's slots drawn for the kerf; the cut outline maker for any artwork. **S**

### 16. Tumbler size sets
One design made at once for several tumbler sizes (such as 20, 30 and 40 oz), each file corrected for its own taper and named by size.
- **Why**: a seller offering a design in three sizes now sets it up three times.
- **Builds on**: the tumbler tool and its saved presets; names in bulk already makes many files in one go. **S**

## Artwork and files

### 17. Image trace
A JPG or PNG logo turned into clean vector outlines, with smoothing, speckle removal and a choice of how many colours to keep, ready to cut or score.
- **Why**: customers send pictures, not vector files, and cutting needs outlines.
- **Builds on**: the curve fitting and region code. Potrace is GPL and could be used, or the outlines traced with the app's own code. **M**

### 18. Single-line text
Lettering drawn as one stroke instead of an outline to fill, for scoring serial numbers, labels and small text many times faster than engraving it.
- **Why**: filled small text is slow and blurs; a single line is crisp and quick.
- **Builds on**: the text code and the tag maker. Needs a free single-line font such as Relief SingleLine or the Hershey fonts; check the licence of the one chosen before shipping it. **M**

### 19. Barcodes and serial plates
Code 128, EAN-13 and Data Matrix codes with serial numbers counted up across a batch, the bars sized to the width the laser burns.
- **Why**: asset tags, inventory labels and product plates; QR codes alone do not cover these.
- **Builds on**: the QR code module, the tag maker's numbering and sheets. **S**

### 20. Sheet nesting
Any cut parts from SVG files (not only rectangles) packed onto as few sheets as possible, turned to fit, with a gap between them, one file a sheet.
- **Why**: saves material on every cutting job with many small parts.
- **Builds on**: the crate maker's sheet packing, extended from boxes to true outlines. **L**
