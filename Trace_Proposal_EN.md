# Trace: an exhibition-learning agent for art students

> Snap a work, and Trace breaks down how it was made, through the lens of your discipline. Every work you see leaves a trace.

---

## 1. The problem

**Where this started:** I'm an interaction design student. At a show I walked up to an installation: I raised my hand and the particles on the wall scattered. What I wanted to know was **what sensor is this, what software, and could I build it?** The wall label only talked about the concept, the gallery staff didn't know the tech, and searching afterwards turned up nothing.

This isn't unique to interaction design. Art students visit exhibitions to learn, and they hit the same three walls:

| Pain point | What happens |
|---|---|
| Labels explain *what*, not *how* | Wall text and AI guides cover context, not technique, process or technical build |
| Photos replace looking | Photographing whole artworks weakens memory of them (Henkel, 2014) |
| Notes scatter and get lost | References sit across camera rolls, Instagram, Pinterest, Are.na and Eagle, with no way to search across visits |

---

## 2. Research findings

- **AI museum guides already exist, but they're built for general visitors.**
  - Smartify works with 700+ institutions.
  - Bloomberg Connects is free across 1,300+ venues.
  - Google Arts & Culture is testing AI audio tours.
  - A wave of "art identifier" apps.

  All of them explain *what* a work is, not *how* it was made.
- **Nothing is built for learners.** No product breaks down technique or technical build by discipline, or builds a record across visits. Artsy and Magnus serve buyers. Pinterest, Are.na and Eagle only store images.
- **Recognition plus explanation is becoming free.** Large platforms such as ByteDance's Doubao already offer it at no cost. Trace shouldn't compete on explanation; it should compete on learning and accumulation.
- **The gap:** discipline-specific breakdowns, plus a personal exhibition archive.
- **Known risk:** general-purpose models misidentify lesser-known works, then write confident analysis of the wrong piece. The design has to guard against this.

---

## 3. Who it's for (hypotheses to validate)

| Focus | Typical user | What they want to know | What they take away |
|---|---|---|---|
| **Interaction** (lead) | Interaction design, creative computing and media arts students | Which sensors and software (TouchDesigner, Unity, Arduino), how it works | A rebuild path for a portfolio project |
| **Painting & printmaking** | Fine art students, students preparing portfolios for art school applications | Brushwork, glazing, composition, materials | Technique notes they can practice from |
| **Visual communication** | Graphic and communication design students | Layout grids, typefaces, print processes | A design reference library |
| **Craft** | Ceramics, textiles, jewelry and furniture students | Materials, forming methods, glazes, process steps | A process archive |

**A built-in use case:** art and design programs commonly ask students to keep sketchbooks or research journals. Trace's archive and export feed straight into that work.

---

## 4. Flow

```mermaid
flowchart TD
    A[First use: 1-minute profile] --> B[(Student profile<br/>discipline · level · goals)]
    B --> C[Capture or upload<br/>work, details, label, short video]
    C --> D[Identify the work<br/>label OCR → image search]
    D --> E[Query databases and the web<br/>by discipline]
    E --> F[Analysis report<br/>annotated image + evidence levels]
    F --> G[Ask when unsure + add-info box]
    G -->|answer or add info| F
    F --> H[Save to history<br/>tags + cross-exhibition links]
    H --> B
```

---

## 5. Features

1. **Student profile:** discipline and goals decide which sources Trace checks and what the report focuses on.
2. **Analysis report:**
   - The work sits in the center, with callout lines to notes around it.
   - Sections follow your discipline: technique, process, or technical build.
   - Every claim carries an evidence level: verified, observed, or inferred.
3. **Ask when unsure:** where Trace isn't confident, it asks you with tap-to-answer options. Answering updates only the affected parts of the report.
4. **Add what you know:** a text box that also takes voice and photos, for things like "the guide said it uses a Kinect".
5. **Question cards:** follow-up questions, prompts to test the work in the room ("wave slowly, then fast; does the lag change?"), and practice suggestions.
6. **History:** search by technique, style or purpose, see links across exhibitions, and export pages for your sketchbook or portfolio.
7. **Phone and web:**
   - On a phone, students capture works in the gallery.
   - On the web, they drag in files, review traces and export pages, since most portfolio work happens on a computer.
   - Where photos aren't allowed, students can scan the label, photograph their own sketch, or describe the work.

---

## 6. Technology and data

**Model:** Claude Opus 5.5 reads images, returns reports in a fixed format, calls the database tools, and searches the web. A thin adapter layer lets us benchmark it against OpenAI models on the same test set.

| Focus | Data sources |
|---|---|
| Painting & printmaking | Met, Art Institute of Chicago and Cleveland Museum of Art open access APIs (CC0); Rijksmuseum (to verify); Smithsonian Open Access; Getty AAT and ULAN vocabularies; Iconclass |
| Visual communication | V&A Collections API; Cooper Hewitt (to verify); Fonts In Use (web) |
| Craft | V&A, Met, Cleveland Museum of Art, Europeana |
| Interaction | Web search and fetch (artist sites, GitHub, Vimeo process videos); Ars Electronica archive; Archive of Digital Art (ADA); Rhizome ArtBase |
| Shared | Wikidata (links between works, artists and exhibitions); our own image index (for recognition and cross-exhibition links) |

Several major museums release open-access images under CC0, which can be used commercially without fees. That gives the first version a strong base to build on.

---

## 7. Constraints and risks

| Risk | Response |
|---|---|
| Photo restrictions | Permanent collections usually allow non-flash photos, but loaned works in special exhibitions are often restricted piece by piece, and some museums ban photos entirely. Label scan, sketch photo and description are core features, not fallbacks |
| Copyright | US copyright lasts the artist's life plus 70 years. User photos stay private, are never shown in a public feed, and are not used for model training. Contemporary works are linked, not copied |
| Privacy | Users may be under 18. Collect the minimum data, and offer export and delete. Check FERPA if we partner with schools, state privacy laws such as California's CCPA, and GDPR if we expand to Europe |
| AI making things up | Never state facts about an unidentified work; label every inference; ask the user when unsure |
| Inaccurate technical guesses | Measure accuracy before launch, and keep "confirmed" clearly separate from "inferred" |

---

## 8. First version and next steps

**Scope:**
- Four focus areas: interaction, painting & printmaking, visual communication, craft.
- Two to three data sources per area.
- Launch in one city dense with art schools and museums, such as New York.

**Validate before building:**
1. Test how accurately the AI infers the technical build of 10 installations whose tech is public.
2. Test recognition accuracy and annotation placement on 20 works.
3. Interview 10 to 15 art and design students and faculty to check the personas and pain points.
4. Run a deeper competitor scan of learning and portfolio tools.
