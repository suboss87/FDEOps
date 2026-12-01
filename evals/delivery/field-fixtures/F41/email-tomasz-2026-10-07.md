From: Tomasz Brevik (systems analyst)
To: Anouk Deverill
Date: 2026-10-07 11:15
Subject: RE: how partner jobs get into the booking system

Hi Anouk,

Answers to your three questions.

1. Partner jobs arrive in a nightly file from the partner portal and are loaded at 02:00. It has run like this since the portal went live in June 2024.
2. Field mapping: the file has one contact field and it is free text. Partners put all sorts in it: two numbers, a tenant and a landlord, "call after 4". We load it into Job notes as it comes. We do not fill any of the structured contact fields from it. Name and address map cleanly.
3. The job reference is ours and is created at load. It is not sent back to the partner. I do not know what the partners tell their customers after they pass the job to us.

Nobody has asked me to change the import. It would be a small change to pull a number out when the text holds exactly one mobile number. I have not looked at how often that is the case.

Unrelated: the web chat widget needs its version upgrade before 2026-11-30 or the supplier stops support.

Tomasz
