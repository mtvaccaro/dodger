# Draft: question to Mapbox sales

Not sent. Matt sends this from his own account if he wants to.

---

Subject: Licensing question: Traffic v1 tiles in a parking app used while driving

Hi,

I'm building Dodger, a web app (PWA) that helps drivers in Brooklyn find street parking. It plans a short drive past curbs that are legal to park on and shows it on a map while the person drives. We'd like to use the mapbox-traffic-v1 vector tiles to steer that route away from congested blocks.

Two questions before we build on it:

1. Your terms say applications "primarily intended for use within vehicles" need a separate commercial licence. Would Dodger fall under that clause? It runs in a phone browser, not in a vehicle system, but people use it while driving.
2. If it does, what does that licence cost at our scale? We expect a few hundred to a few thousand monthly users at first, all in Brooklyn, with about 20 traffic tiles per route.

Also, may we fetch traffic tiles once on a server and serve them to all our users for a few minutes, instead of each phone fetching its own? And may we keep congestion levels over time to build our own typical-traffic history?

We render maps with MapLibre GL rather than Mapbox GL JS. Please tell us if that changes anything.

Thanks,
Matt
Dodger
