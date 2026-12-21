import { useState } from 'react';
import api from '../../api/index.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { newClientId } from '../../utils/chatMessages.js';
import { groupChanges, groupErrorText } from '../../utils/groupChat.js';
import ChatDialog from './ChatDialog.jsx';
import PeoplePicker from './PeoplePicker.jsx';

async function applyEdits(group, wanted) {
  const { rename, invite, cancel } = groupChanges(group, wanted);
  if (rename) await api.chat.renameGroup(group._id, wanted.name);
  for (const user of cancel) await api.chat.removeMember(group._id, user._id);
  if (invite.length > 0) await api.chat.invite(group._id, invite);
}

const FIELD_CLASS =
  'mt-1 w-full rounded-xl border border-hive-border bg-hive-elevated px-3 py-2 text-sm font-normal text-hive-ink focus:border-hive-honey focus:outline-none';

export default function NewGroupDialog({ onClose, onCreated }) {
  const { user } = useAuth();
  const [clientId] = useState(newClientId);
  const [name, setName] = useState('');
  const [people, setPeople] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const usernames = people.map((person) => person.username);
  const canCreate = !saving && name.trim().length > 0 && usernames.length > 0;

  async function create(event) {
    event.preventDefault();
    if (!canCreate) return;
    setSaving(true);
    setError('');
    try {
      const wanted = { name: name.trim(), usernames };
      const res = await api.chat.createGroup({ ...wanted, clientId });
      await applyEdits(res.data.conversation, wanted);
      onCreated(res.data.conversation);
    } catch (err) {
      setError(groupErrorText(err, 'You are starting too many chats. Try again later.'));
      setSaving(false);
    }
  }

  return (
    <ChatDialog title="New group" titleId="new-group-title" onClose={onClose}>
      <form onSubmit={create} className="mt-4 space-y-3">
        <label className="block text-xs font-bold text-hive-secondary">
          Group name
          <input
            type="text"
            value={name}
            maxLength={50}
            onChange={(event) => setName(event.target.value)}
            className={FIELD_CLASS}
          />
        </label>
        <PeoplePicker
          label="Invite people"
          selected={people}
          onChange={setPeople}
          hiddenIds={[user?._id]}
          disabled={saving}
        />
        {error && (
          <p role="alert" className="text-xs font-semibold text-red-600">
            {error}
          </p>
        )}
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={!canCreate}
            className="rounded-full bg-hive-honey px-4 py-1.5 text-xs font-bold text-[#FFFDF8] transition hover:bg-hive-honeyHover disabled:opacity-50 dark:text-[#1F170E]"
          >
            {saving ? 'Creating…' : 'Create group'}
          </button>
        </div>
      </form>
    </ChatDialog>
  );
}
