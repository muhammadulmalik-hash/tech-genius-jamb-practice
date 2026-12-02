/* Fixed computer-lab photo background for the Create and Take a Test pages.
   The styling lives in `.page-lab-bg` in globals.css: the photo covers the
   whole page behind the header, content and footer, at full strength with
   no overlay or fade. Page headings sit on a solid cream panel
   (`.page-heading-panel`) so they stay readable over the photo.
   Rendered once per page, in every stage. */
export default function LabBackground() {
  return <div aria-hidden="true" className="page-lab-bg" />;
}
