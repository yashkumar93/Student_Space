import React, { useState } from 'react';
import { Bookshelf } from './motion/bookshelf';
import { Switch } from './motion/switch';
import './AssessmentBookshelf.css';

const types = { theory: 'Theory', lab: 'Lab', project: 'Project', quiz: 'Quiz' };
const bindings = [
  ['#50583e', 56], ['#293444', 51], ['#a44531', 43], ['#ddd0ad', 78],
  ['#204a70', 72], ['#383838', 54], ['#cda33f', 45], ['#3d644d', 63],
  ['#80796b', 48], ['#713b30', 69],
];
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export default function AssessmentBookshelf({ briefs, selected, onSelect }) {
  const [sound, setSound] = useState(false);
  const books = briefs.map((brief, index) => {
    const [color, thickness] = bindings[index % bindings.length];
    const author = types[brief.assessment_type] || 'Assessment';
    const due = brief.due_at ? 'Due ' + dateFormat.format(new Date(brief.due_at)) : 'No deadline';
    const status = brief.submission ? 'Submitted' : brief.due_at && Date.parse(brief.due_at) <= Date.now() ? 'Closed' : 'Open';
    return { id: brief.id, buttonId: 'assessment-book-' + brief.id, title: brief.title, author, color, thickness,
      accessibleName: brief.title + ' ' + status + ', ' + author + ', ' + due };
  });
  return <div className="assessment-library">
    <div className="assessment-stage">
      <Bookshelf className="assessment-books" books={books} value={selected ?? null} onValueChange={onSelect}
        height={450} gap={4} openGap={20} labels={{ label: 'Assessment bookshelf' }} sound={sound} />
    </div>
    <Switch className="assessment-sound" label="Book sounds" checked={sound} onCheckedChange={setSound} />
  </div>;
}
