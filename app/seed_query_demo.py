"""Add labelled, repeatable query fixtures to an existing local vendor workspace."""
import argparse
import sqlite3
from datetime import datetime, timedelta, timezone


def seed(database, vendor):
    with sqlite3.connect(database) as db:
        business = db.execute('SELECT name FROM businesses WHERE id=?', (vendor,)).fetchone()
        if not business:
            raise ValueError('Choose an existing vendor.')
        product = db.execute('SELECT id FROM vendor_services WHERE vendor=? AND deleted=0 LIMIT 1', (vendor,)).fetchone()
        if not product:
            raise ValueError('Vendor needs an existing service.')
        product = product[0]
        prefix = 'demo-query-' + vendor + '-'
        now = datetime.now(timezone.utc)
        questions = [
            'Can our group of four request a Saturday slot?',
            'What happens if bad weather interrupts the activity?',
            'Can I request a different pickup point?',
            'Is there a student group offer?',
            'How should I prepare for my first visit?',
            'Can a spectator join us at the activity spot?',
            'When can I collect activity photos?',
            'Who can review my eligibility questions?',
        ]
        for i, question in enumerate(questions):
            question = '[DEMO] ' + question
            db.execute('INSERT OR IGNORE INTO asked(vendor,product,question,hits,answered_hits,missed_hits) VALUES(?,?,?,?,0,?)', (vendor, product, question, i + 1, i + 1))
            ref = prefix + str(i)
            visitor = 'demo-traveller-' + str(i + 1)
            solved = i >= 4
            reply = '[DEMO] Your request has been recorded for this fictional walkthrough. No booking or eligibility approval is implied.' if solved else '[DEMO] This request needs operator review.'
            db.execute('INSERT OR IGNORE INTO chat_turns(id,vendor,product,visitor,outcome) VALUES(?,?,?,?,?)', (ref,vendor,product,visitor,'answered' if solved else 'unmatched'))
            db.execute('INSERT OR IGNORE INTO turn_details(turn_id,question,reply,created) VALUES(?,?,?,?)', (ref,question,reply,(now-timedelta(hours=i*8)).strftime('%Y-%m-%d %H:%M:%S')))
            if i < 4:
                db.execute('INSERT OR IGNORE INTO tickets(id,visitor,product,question,context,status,hold,query_ref,assignee,channel,reason,due_at) VALUES(?,?,?,?,?,?,0,?,?,?,?,?)', (ref,visitor,product,question,business[0]+' · [DEMO] Fictional enquiry for UI testing. No real customer or booking.','Open',ref,'Demo operator','My trips','Demo follow-up',(now+timedelta(hours=-24 if i==0 else 24+i)).isoformat()))
        for i, question in enumerate(['Where can I review my enquiry?', 'How do I contact the operator?', 'Can I request a group visit?', 'Can I ask about accessibility?', 'How are changes to a request handled?']):
            db.execute('INSERT OR IGNORE INTO answers(id,vendor,product,question,variants,answer,active,kind) VALUES(?,?,?,?,?,?,0,?)', (prefix+'answer-'+str(i),vendor,product,'[DEMO] '+question,'','[DEMO] Sample library entry for interface testing. Contact the operator for verified information. This entry is paused and does not establish business policy.','query'))
        print('Demo fixtures ready: 8 unanswered questions, 5 paused library answers, 4 follow-ups and 8 history records. Existing fixtures are preserved on rerun.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--database', required=True)
    parser.add_argument('--vendor', required=True)
    args = parser.parse_args()
    seed(args.database, args.vendor)
