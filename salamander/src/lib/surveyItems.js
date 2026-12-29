export const SCALES = {
    agree: ['Strongly disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly agree'],
    frequency: ['Rarely or never', 'A few times a year', 'About once a month', 'About once a week', 'Every day or almost every day'],
    volume: ['0 to 1', '2 to 5', '6 to 11', '12 to 24', '25 or more'],
}

export const EVALUATION_ITEMS = [
    { id: 'r1', text: 'The books recommended to me matched my reading interests.' },
    { id: 'r2', text: 'I would be interested in reading many of the recommended books.' },
    { id: 'r3', text: 'The recommendations fit the tastes I told the app about.' },
    { id: 'n1', text: 'The app recommended books I had not heard of before.' },
    { id: 'n2', text: "The recommendations introduced me to authors or genres I don't usually read." },
    { id: 'n3', text: 'I discovered books I would not have found on my own.' },
    { id: 'd1', text: 'The recommended books covered a variety of genres and topics.' },
    { id: 'd2', text: 'The recommended books were by a variety of different authors.' },
    { id: 'd3', text: 'The recommendations felt too similar to each other.' },
    { id: 'd4', text: 'The list offered a good mix of familiar and unfamiliar books.' },
    { id: 's1', text: 'Overall, I am satisfied with the recommendations I received.' },
    { id: 's2', text: 'The recommendations helped me decide what to read next.' },
    { id: 's3', text: 'I would use an app like this to find books to read.' },
    { id: 'attn', text: 'To show you are paying attention, please select "Agree" for this item.' },
]

export const PROFILE_ITEMS = [
    { id: 't1', scale: 'frequency', text: 'How often do you read books for pleasure?' },
    { id: 't2', scale: 'volume', text: 'About how many books do you read in a typical year?' },
    { id: 't3', text: 'I often read books outside the genres I usually choose.' },
    { id: 't4', text: 'I like trying authors I have never heard of.' },
    { id: 't5', text: 'I usually choose books that are similar to ones I have already enjoyed.' },
]

export const ALL_ITEMS = [...EVALUATION_ITEMS, ...PROFILE_ITEMS]
export const ITEM_IDS = ALL_ITEMS.map((item) => item.id)
export const scaleFor = (item) => SCALES[item.scale ?? 'agree']