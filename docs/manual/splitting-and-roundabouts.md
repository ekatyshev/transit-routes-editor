# Splitting roads and roundabouts

A route can only contain whole ways. When it uses a part of one, the way has to be split in two. TREdi asks before it does so.

![The question before a road is split](images/split.png)

The question names each road, where it is split, and what uses it. Meanwhile you can move the map, and a click on a road in the question shows the place. Press **Split and continue** or **Cancel**.

Other routes, areas and boundaries keep both parts, so nothing breaks for them. Turn restrictions keep the part at their junction. If nothing tells which part a rule belongs to, you are told before the split, so that you can check it afterwards.

If no route needs a split any more and it has not been saved yet, TREdi undoes it by itself.

## Split a road by hand

1. Right-click the road and choose **Split**, or choose it in the **Ways** tab and press **Split…**.
2. Click where the road should be split. Large yellow points are intersections. Between the points of the road a new one is added, which does not change its shape. Beside a stop of the open route there is a point ready to click.
3. Confirm with **Split and continue**.

If the road is in the open route, both parts stay in it. Remove the one that is not used.

A closed way, such as a roundabout, is split at two places, because one cut does not divide it. Click one after the other, anywhere on it. To choose another first place, click the first one again. Each route keeps the parts it runs over. Where a route enters or leaves the loop at other points, the loop is split there too, so that the route stays connected. If the open route ends on the loop, all parts stay in it, and you remove those it does not use.

## Roundabouts

When you click a roundabout at the end of a route, TREdi asks which exit the route takes.

![The exits of a roundabout](images/roundabout.png)

Choose an exit on the map or in the panel, or press its number. The exit road is added, and of the roundabout only the part that is driven. For that the roundabout is split where the route enters and leaves it, and you are asked first, unless it is already split there. If the route goes all the way round and back, nothing is split.

**Build path from stops**, **Fill**, and the path that is [suggested after you change stops](rerouting.md#suggestions), do the same with each roundabout on the way: the route gets only the part that is driven. A roundabout at the very start or end of a path stays whole.

Many routes in OSM contain a whole roundabout, and that is fine too. The map then shows all of it, with arrows only on the part that is driven. Every other closed way is shown in the same way.

If the route ends there, choose **Finishes on the roundabout** and click the point. At the start of a route it works the same way, backwards: you choose where the route comes from, or **Starts on the roundabout**.

## Other loops

For any other closed road, click the point where the route enters it, unless the route already ends there, and then the point where it leaves or finishes. Where both directions are allowed, you choose between **The shorter way** and **The longer way**. To go all the way round, click the first point again.

If a loop is already the last road of a route, choose it in the **Ways** tab and press **Exit or end…**.
