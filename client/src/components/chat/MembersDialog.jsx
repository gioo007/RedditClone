import { useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api/index.js';
import { groupErrorText } from '../../utils/groupChat.js';
import HexAvatar from '../HexAvatar.jsx';
import ChatDialog from './ChatDialog.jsx';
import PeoplePicker from './PeoplePicker.jsx';

const FIELD_CLASS =
  'min-w-0 flex-1 rounded-xl border border-hive-border bg-hive-elevated px-3 py-1.5 text-sm font-normal text-hive-ink focus:border-hive-honey focus:outline-none';
const BUTTON_CLASS =
  'shrink-0 rounded-full border border-hive-border px-3 py-1.5 text-xs font-bold text-hive-ink transition hover:bg-hive-recessed disabled:opacity-50';
const REMOVE_CLASS = 'shrink-0 text-xs font-bold text-red-600 hover:underline disabled:opacity-50';

function Person({ person, note, action }) {
  return (
    <li className="flex items-center gap-2.5 py-1.5">
      <HexAvatar name={person.displayName || person.username} src={person.avatarUrl} />
      <Link
        to={`/u/${person.username}`}
        className="min-w-0 flex-1 truncate text-sm font-semibold text-hive-ink hover:underline"
      >
        u/{person.username}
      </Link>
      {note && <span className="shrink-0 text-[11px] text-hive-muted">{note}</span>}
      {action}
    </li>
  );
}

function InlineForm({ label, value, onChange, onSubmit, disabled, button, ...input }) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!disabled) onSubmit();
      }}
      className="mt-3"
    >
      <label className="block text-xs font-bold text-hive-secondary">
        {label}
        <span className="mt-1 flex items-center gap-2">
          <input
            type="text"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            className={FIELD_CLASS}
            {...input}
          />
          <button type="submit" disabled={disabled} className={BUTTON_CLASS}>
            {button}
          </button>
        </span>
      </label>
    </form>
  );
}

export default function MembersDialog({ conversation, meId, onChanged, onLeave, onClose }) {
  const [name, setName] = useState(conversation.name);
  const [people, setPeople] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const isOwner = conversation.owner?._id === meId;
  const members = (conversation.members || []).filter(Boolean);
  const invited = (conversation.invited || []).filter(Boolean);

  async function run(action) {
    setBusy(true);
    setError('');
    try {
      await action();
      return true;
    } catch (err) {
      setError(groupErrorText(err, 'You are inviting people too fast. Try again later.'));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const change = (request) =>
    run(async () => {
      const res = await request();
      onChanged(res.data);
    });

  async function invite(event) {
    event.preventDefault();
    if (busy || people.length === 0) return;
    const usernames = people.map((person) => person.username);
    if (await change(() => api.chat.invite(conversation._id, usernames))) setPeople([]);
  }

  function remove(person) {
    if (!window.confirm(`Remove u/${person.username} from ${conversation.name}?`)) return;
    change(() => api.chat.removeMember(conversation._id, person._id));
  }

  function leave() {
    const question =
      members.length === 1
        ? `Leave ${conversation.name}? You're the last member, so the group and its messages will be deleted.`
        : `Leave ${conversation.name}?`;
    if (window.confirm(question)) run(onLeave);
  }

  return (
    <ChatDialog title={conversation.name} titleId="members-title" onClose={onClose}>
      {isOwner && (
        <>
          <InlineForm
            label="Group name"
            value={name}
            maxLength={50}
            onChange={setName}
            onSubmit={() => change(() => api.chat.renameGroup(conversation._id, name.trim()))}
            disabled={busy || !name.trim() || name.trim() === conversation.name}
            button="Rename"
          />
          <form onSubmit={invite} className="mt-3">
            <PeoplePicker
              label="Invite people"
              selected={people}
              onChange={setPeople}
              hiddenIds={[...members, ...invited].map((person) => person._id)}
              disabled={busy}
            />
            {people.length > 0 && (
              <div className="mt-2 flex justify-end">
                <button type="submit" disabled={busy} className={BUTTON_CLASS}>
                  Invite
                </button>
              </div>
            )}
          </form>
        </>
      )}

      {error && (
        <p role="alert" className="mt-3 text-xs font-semibold text-red-600">
          {error}
        </p>
      )}

      <h3 className="mt-4 text-xs font-bold text-hive-secondary">Members</h3>
      <ul className="mt-1">
        {members.map((person) => (
          <Person
            key={person._id}
            person={person}
            note={person._id === conversation.owner?._id ? 'Owner' : ''}
            action={
              isOwner &&
              person._id !== meId && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => remove(person)}
                  aria-label={`Remove u/${person.username}`}
                  className={REMOVE_CLASS}
                >
                  Remove
                </button>
              )
            }
          />
        ))}
      </ul>

      {invited.length > 0 && (
        <>
          <h3 className="mt-3 text-xs font-bold text-hive-secondary">Invited</h3>
          <ul className="mt-1">
            {invited.map((person) => (
              <Person
                key={person._id}
                person={person}
                action={
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      change(() => api.chat.removeMember(conversation._id, person._id))
                    }
                    aria-label={`Cancel invite for u/${person.username}`}
                    className={REMOVE_CLASS}
                  >
                    Cancel invite
                  </button>
                }
              />
            ))}
          </ul>
        </>
      )}

      <div className="mt-4 border-t border-hive-border pt-3">
        <button type="button" disabled={busy} onClick={leave} className={REMOVE_CLASS}>
          Leave group
        </button>
      </div>
    </ChatDialog>
  );
}
